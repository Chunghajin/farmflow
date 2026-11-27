#!/usr/bin/env python3
"""
FarmFlow 공지사항 스크래퍼
대상: 농림축산검역본부 / 농림축산식품부 / 축산물품질평가원 / 국가동물방역통합시스템(KAHIS)

파이프라인:
  크롤링 → 원문 추출 → Gemini 2줄 요약 → Supabase notices 테이블 저장

실행: 매일 KST 10:00, 17:00  (GitHub Actions cron UTC 01:00, 08:00)
"""

import os
import re
import time
from collections import defaultdict
from typing import Optional

import requests
from bs4 import BeautifulSoup
from supabase import create_client, Client

# ── 환경 변수 ─────────────────────────────────────────────────────
SUPABASE_URL   = os.environ["SUPABASE_URL"]
SUPABASE_KEY   = os.environ["SUPABASE_SERVICE_KEY"]   # secret 키(sb_secret_...) 또는 legacy service_role
GEMINI_KEY     = os.environ["GEMINI_KEY"]

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "ko-KR,ko;q=0.9",
}

MAX_PER_SITE = 8   # 사이트당 최신 N개만 처리


# ── Supabase ──────────────────────────────────────────────────────

def get_supabase() -> Client:
    return create_client(SUPABASE_URL, SUPABASE_KEY)


def get_existing_urls(sb: Client) -> set:
    res = (
        sb.table("notices")
        .select("source_url")
        .not_.is_("source_url", "null")
        .execute()
    )
    return {r["source_url"] for r in (res.data or []) if r.get("source_url")}


def cleanup_old_notices(sb: Client, days: int = 30) -> None:
    from datetime import datetime, timedelta, timezone
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    res = (
        sb.table("notices")
        .delete()
        .lt("created_at", cutoff)
        .execute()
    )
    deleted = len(res.data) if res.data else 0
    if deleted:
        print(f"🗑️  {days}일 이상 된 공지 {deleted}개 삭제\n")


def save_notice(sb: Client, tag: str, title: str, body: str, source_url: str) -> bool:
    try:
        sb.table("notices").insert({
            "tag":        tag,
            "title":      title,
            "body":       body,
            "source_url": source_url,
        }).execute()
        return True
    except Exception as e:
        print(f"  ❌ DB 저장 실패: {e}")
        return False


# ── Gemini 요약 ───────────────────────────────────────────────────

# 모델·대체·thinking 규칙은 Edge Function(_shared/gemini.ts)과 같다.
#   GEMINI_MODEL          : 기본 모델 (없으면 gemini-3.6-flash)
#   GEMINI_FALLBACK_MODEL : 기본 모델이 503·429·시간 초과면 한 번 더 시도 (없으면 gemini-3.8-flash, 'none'이면 안 함)
#   GEMINI_TIMEOUT_MS     : 한 번 호출의 시간 제한 (기본 20초, 대체도 같은 제한)
#   GEMINI_THINKING_LEVEL : gemini-2.5-* 는 thinkingBudget 0, 그 밖은 thinkingLevel(비우면 3.6은 minimal·그 밖은 low, 'default'면 보내지 않음)
# 2026-11-27: 새 Gemini 키는 gemini-2.5-flash에 접근하지 못했고(신규 사용자 제한), 3.8-flash는 과부하(503)가 계속됐다.
DEFAULT_GEMINI_MODEL = "gemini-3.6-flash"
DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-3.8-flash"
THINKING_HEADROOM_TOKENS = 1024   # thinking 토큰도 maxOutputTokens 안에서 쓰이므로 여유를 둔다


def _env(name: str) -> str:
    return (os.environ.get(name) or "").strip()


GEMINI_MODEL = _env("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL
_fb = _env("GEMINI_FALLBACK_MODEL") or DEFAULT_GEMINI_FALLBACK_MODEL
GEMINI_FALLBACK_MODEL = None if _fb.lower() == "none" or _fb == GEMINI_MODEL else _fb
try:
    GEMINI_TIMEOUT_SEC = max(float(_env("GEMINI_TIMEOUT_MS") or 20000), 1) / 1000
except ValueError:
    GEMINI_TIMEOUT_SEC = 20.0
RETRYABLE = {503, 429, "timeout"}


def thinking_config(model: str) -> Optional[dict]:
    level = _env("GEMINI_THINKING_LEVEL").lower()
    if level == "default":
        return None
    if model.startswith("gemini-2.5-"):
        return {"thinkingBudget": 0}
    # 모델마다 가장 낮은 단계: 3.6-flash는 minimal, 그 밖(3.8 등)은 low(3.8은 minimal 미지원)
    return {"thinkingLevel": level or ("minimal" if model.startswith("gemini-3.6-flash") else "low")}


def _gemini_once(model: str, prompt: str, max_tokens: int):
    """한 번 호출. (텍스트, None) 또는 (None, 상태코드|'timeout'|'error')."""
    thinking = thinking_config(model)
    thinking_on = not (thinking and thinking.get("thinkingBudget") == 0)
    gen_config = {"temperature": 0, "maxOutputTokens": max_tokens + (THINKING_HEADROOM_TOKENS if thinking_on else 0)}
    if thinking:
        gen_config["thinkingConfig"] = thinking
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    try:
        r = requests.post(url, json={"contents": [{"parts": [{"text": prompt}]}], "generationConfig": gen_config},
                          headers={"x-goog-api-key": GEMINI_KEY}, timeout=GEMINI_TIMEOUT_SEC)
    except requests.Timeout:
        return None, "timeout"
    except requests.RequestException as e:
        print(f"  ⚠️  Gemini 요청 실패({model}): {type(e).__name__}")
        return None, "error"
    if r.status_code != 200:
        return None, r.status_code
    parts = (r.json().get("candidates") or [{}])[0].get("content", {}).get("parts", [])
    return "".join(p.get("text", "") for p in parts if not p.get("thought")).strip(), None


def gemini_text(prompt: str, max_tokens: int):
    """기본 모델 → (503·429·시간 초과면) 대체 모델. (텍스트|None, 답한 모델|None)."""
    text, err = _gemini_once(GEMINI_MODEL, prompt, max_tokens)
    if err is None:
        return text, GEMINI_MODEL
    print(f"  ⚠️  Gemini {GEMINI_MODEL}: {err}")
    if GEMINI_FALLBACK_MODEL and err in RETRYABLE:
        text, err2 = _gemini_once(GEMINI_FALLBACK_MODEL, prompt, max_tokens)
        if err2 is None:
            print(f"  ↪️  대체 모델 {GEMINI_FALLBACK_MODEL}로 요약")
            return text, GEMINI_FALLBACK_MODEL
        print(f"  ⚠️  Gemini {GEMINI_FALLBACK_MODEL}: {err2}")
    return None, None


def summarize(title: str, raw: str) -> str:
    """Gemini로 축산 농가용 2줄 요약 생성."""
    prompt = (
        "다음 공지사항을 축산 농가가 읽기 쉽게 2줄 이내로 요약하세요.\n"
        "핵심 행동 사항이 있으면 포함하세요. **, ##, 인사말 절대 금지.\n\n"
        f"제목: {title}\n내용: {raw[:800]}"
    )
    text, _model = gemini_text(prompt, 150)
    if text:
        return text
    return raw[:200] if raw else title


# ── HTML 유틸 ─────────────────────────────────────────────────────

def fetch(url: str, method: str = "GET", data: Optional[dict] = None,
          retries: int = 2) -> Optional[BeautifulSoup]:
    for attempt in range(retries):
        try:
            fn = requests.post if method == "POST" else requests.get
            r = fn(url, headers=HEADERS, data=data, timeout=15)
            r.raise_for_status()
            r.encoding = r.apparent_encoding or "utf-8"
            return BeautifulSoup(r.text, "html.parser")
        except Exception as e:
            print(f"  fetch 실패({attempt + 1}/{retries}): {e}")
            time.sleep(2)
    return None


def extract_body_text(soup: BeautifulSoup) -> str:
    """공통 본문 추출 — 여러 selector를 순서대로 시도."""
    for sel in [
        ".board-view-content", ".view-content", ".cont-box",
        ".board_cont", "td.content", "div.content",
        ".view_content", ".bbs_content", "#content_area",
        ".write_content", ".detail_content", ".read_area",
        "article",
    ]:
        el = soup.select_one(sel)
        if el:
            text = el.get_text(" ", strip=True)
            if len(text) > 40:
                return text[:800]
    # 최후 수단: <body> 전체 텍스트에서 앞부분 건너뛰기
    body = soup.find("body")
    return body.get_text(" ", strip=True)[200:800] if body else ""


def norm_date(raw: str) -> str:
    # "2026.06.04" → "2026-06-04"
    return re.sub(r"[./]", "-", raw.strip())[:10]


# ── 1. 농림축산검역본부 ───────────────────────────────────────────
# https://www.qia.go.kr/listwebQiaCom.do?type=6_18_1bdsm&pager.offset=0

def scrape_qia() -> list[dict]:
    soup = fetch("https://www.qia.go.kr/listwebQiaCom.do?type=6_18_1bdsm&pager.offset=0")
    if not soup:
        return []
    results = []
    for tr in soup.select("table.board-list tr"):
        a  = tr.select_one("td.title a")
        dt = tr.select_one("td.date")
        if not a or not dt:
            continue
        href = a.get("href", "")
        if not href:
            continue
        results.append({
            "tag":   "검역본부",
            "title": a.get_text(strip=True),
            "url":   "https://www.qia.go.kr" + href,
        })
    return results[:MAX_PER_SITE]


# ── 2. 농림축산식품부 ─────────────────────────────────────────────
# https://www.mafra.go.kr/home/5109/subview.do?enc=...

def scrape_mafra() -> list[dict]:
    LIST = (
        "https://www.mafra.go.kr/home/5109/subview.do"
        "?enc=Zm5jdDF8QEB8JTJGYmJzJTJGaG9tZSUyRjc5MiUyRmFydGNsTGlzdC5kbyUzRg%3D%3D"
    )
    soup = fetch(LIST)
    if not soup:
        return []
    results = []
    for tr in soup.select("table tbody tr"):
        tds = tr.find_all("td")
        if len(tds) < 2:
            continue
        a = next((td.find("a", href=True) for td in tds if td.find("a", href=True)), None)
        if not a:
            continue
        href = a["href"]
        if not href.startswith("/"):
            continue
        for badge in a.select("span.new, span.ico_new, em.new"):
            badge.decompose()
        title = re.sub(r"\s+", " ", a.get_text(strip=True)).strip()
        results.append({
            "tag":   "농식품부",
            "title": title,
            "url":   "https://www.mafra.go.kr" + href,
        })
    return results[:MAX_PER_SITE]


# ── 3. 축산물품질평가원 ──────────────────────────────────────────
# https://www.ekape.or.kr/board/list.do?menuId=menu160301

def scrape_ekape() -> list[dict]:
    soup = fetch("https://www.ekape.or.kr/board/list.do?menuId=menu160301")
    if not soup:
        return []
    results = []
    for tr in soup.select("table tbody tr"):
        tds = tr.find_all("td")
        if len(tds) < 2:
            continue
        a = next((td.find("a") for td in tds if td.find("a")), None)
        if not a:
            continue
        onclick = (a.get("href") or "") + " " + (a.get("onclick") or "")
        m = re.search(r"goBoardView\(['\"]?(\d+)['\"]?\)", onclick)
        if m:
            url = (
                f"https://www.ekape.or.kr/board/view.do"
                f"?menuId=menu160301&boardSeq={m.group(1)}"
            )
        else:
            href = a.get("href", "")
            if not href or href.startswith("javascript"):
                continue
            url = "https://www.ekape.or.kr" + href if href.startswith("/") else href
        results.append({
            "tag":   "축산원",
            "title": a.get_text(strip=True),
            "url":   url,
        })
    return results[:MAX_PER_SITE]


# ── 4. KAHIS 가축전염병 발생현황 ──────────────────────────────────
# https://home.kahis.go.kr/home/lkntscrinfo/selectLkntsOccrrncList.do
# 표 데이터 → 질병별 그룹핑 → 요약 공지 생성

def scrape_kahis() -> list[dict]:
    soup = fetch(
        "https://home.kahis.go.kr/home/lkntscrinfo/selectLkntsOccrrncList.do"
    )
    if not soup:
        return []

    # 컬럼 순서: 질병명(0) | 농장명(1) | 지역(2) | 발생일(3) | 축종(4) | 두수(5) | ...
    rows = soup.select("tr")
    grouped: dict[str, list[dict]] = defaultdict(list)

    for tr in rows:
        cells = tr.find_all("td", class_="list_g_line")
        if len(cells) < 5:
            continue
        disease  = cells[0].get_text(strip=True)
        region   = cells[2].get_text(strip=True)
        date_raw = cells[3].get_text(strip=True)
        livestock = cells[4].get_text(strip=True)
        count_el = tr.find("td", class_="list_g_line1")
        count    = count_el.get_text(strip=True) if count_el else "?"

        if not disease:
            continue

        # 날짜 첫 10자만 ("2026-06-04(2026-06-04)" → "2026-06-04")
        date = re.sub(r"\(.*\)", "", date_raw).strip()[:10]

        grouped[disease].append({
            "region":    " ".join(region.split()[:2]),  # 시도+시군구만
            "date":      date,
            "livestock": livestock,
            "count":     count,
        })

    results = []
    for disease, cases in grouped.items():
        latest_date = max(c["date"] for c in cases)
        regions = list(dict.fromkeys(c["region"] for c in cases))[:3]
        total   = sum(int(c["count"]) for c in cases if c["count"].isdigit())
        livestock = cases[0]["livestock"]

        region_str = ", ".join(regions) + ("" if len(regions) < 3 else " 외")
        title = f"{disease} {len(cases)}건 발생"
        raw   = (
            f"발생 지역: {region_str}\n"
            f"축종: {livestock}\n"
            f"발생 두수: {total}두\n"
            f"최근 발생일: {latest_date}"
        )
        # KAHIS는 상세 URL이 없으므로 고유 식별자로 사용
        source_url = f"kahis:{disease}:{latest_date}"

        results.append({
            "tag":   "질병 발생",
            "title": title,
            "raw":   raw,
            "url":   source_url,
        })

    return results


# ── 메인 ─────────────────────────────────────────────────────────

def main():
    print("=" * 55)
    print("FarmFlow 공지사항 스크래퍼 시작")
    print("=" * 55)

    sb       = get_supabase()
    existing = get_existing_urls(sb)
    print(f"기존 수집 URL: {len(existing)}개\n")

    # (사이트명, 스크래퍼 함수, 상세페이지_있음)
    scrapers = [
        ("농림축산검역본부",  scrape_qia,   True),
        ("농림축산식품부",    scrape_mafra, True),
        ("축산물품질평가원",  scrape_ekape, True),
        ("KAHIS 발생현황",    scrape_kahis, False),  # 표 데이터 — 상세 URL 없음
    ]

    total = 0

    for site_name, scraper_fn, has_detail in scrapers:
        print(f"[{site_name}] 크롤링 중...")
        items = scraper_fn()
        print(f"  → {len(items)}개 발견")

        new_items = [it for it in items if it["url"] not in existing]
        print(f"  → 신규 {len(new_items)}개")

        for item in new_items:
            # ── 본문 확보 ──────────────────────────────────────
            if has_detail:
                detail_soup = fetch(item["url"])
                raw_body = extract_body_text(detail_soup) if detail_soup else ""
            else:
                raw_body = item.get("raw", "")

            if not raw_body:
                raw_body = item["title"]

            # ── Gemini 요약 ────────────────────────────────────
            body = summarize(item["title"], raw_body)
            time.sleep(0.5)   # Gemini rate-limit 여유

            # ── 저장 ──────────────────────────────────────────
            ok = save_notice(sb, item["tag"], item["title"], body, item["url"])
            if ok:
                existing.add(item["url"])
                total += 1
                print(f"  ✅ {item['title'][:50]}")

            time.sleep(0.8)   # 서버 과부하 방지

        print()

    print(f"완료 — 총 {total}개 신규 공지 저장\n")
    cleanup_old_notices(sb, days=30)


if __name__ == "__main__":
    main()
