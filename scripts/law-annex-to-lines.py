#!/usr/bin/env python3
"""법령 별표(호·목·번호로 된 문단) PDF → 항목마다 한 줄, 상위 항목 문맥을 앞에 붙인 텍스트 (적재용)

    pdftotext -layout 별표2.pdf b2.txt
    python3 scripts/law-annex-to-lines.py b2.txt --title "…" --source "…" > 별표2_정리.txt

왜: 별표 2(보상금 지급·감액 기준)처럼 "2. 감액 → 자. 신고 지연 → 1) 다음날 신고: 100분의 10"으로 내려가는 문서는
하위 번호만 따로 떨어지면 무엇의 10%인지 사라진다. 맨 아래 항목마다 "상위 — 상위 — 항목" 한 줄로 만들어
ingest-legal.mjs --by-line으로 넣는다(줄을 자르지 않음).
단계: 1. (호) → 가. (목) → 1) → 가) → (1). 칸 안 줄바꿈은 한글끼리면 붙이고, 여러 칸 공백은 하나로 줄인다.
"""
import argparse
import re

LEVELS = [
    re.compile(r"^(\d+)\.\s+(.*)$"),          # 1.
    re.compile(r"^([가-힣])\.\s+(.*)$"),       # 가.
    re.compile(r"^(\d+)\)\s+(.*)$"),           # 1)
    re.compile(r"^([가-힣])\)\s+(.*)$"),       # 가)
    re.compile(r"^\((\d+)\)\s+(.*)$"),         # (1)
]
LABEL = ["{}.", "{}.", "{})", "{})", "({})"]


def join(a: str, b: str) -> str:
    if not a:
        return b
    if re.search(r"[가-힣ㆍ·ᆞ]$", a) and re.match(r"^[가-힣ㆍ·ᆞ]", b):
        return a + b
    return a + " " + b


def tidy(s: str) -> str:
    s = s.replace("ᆞ", "ㆍ")
    return re.sub(r"\s+", " ", s).strip()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("path")
    ap.add_argument("--title", required=True)
    ap.add_argument("--source", required=True)
    # 호(1. 2. …)의 머리 문장은 길어서 모든 줄 앞에 반복하면 검색이 흐려진다. 원문은 한 번만 쓰고 하위 줄에는 짧은 이름만
    ap.add_argument("--l1", action="append", default=[], help='호 짧은 이름 "번호=이름" (예: "2=보상금 감액 기준")')
    args = ap.parse_args()

    lines = open(args.path, encoding="utf-8").read().replace("\f", "\n").split("\n")
    nodes = []           # [level, label, text, has_child]
    stack = []           # 각 단계의 현재 노드 index
    intro = []
    for raw in lines:
        s = raw.strip()
        if not s or s.startswith("■"):
            continue
        lv = next((i for i, rx in enumerate(LEVELS) if rx.match(s)), None)
        # "1) …"가 목 아래가 아닌데 나오면(본문 속 번호) 그냥 이어 붙인다
        if lv is not None and lv > 0 and not stack:
            lv = None
        if lv is not None:
            m = LEVELS[lv].match(s)
            stack = stack[:lv]
            while len(stack) < lv:          # 단계를 건너뛰면 빈 자리
                stack.append(None)
            if stack and stack[-1] is not None:
                nodes[stack[-1]][3] = True
            for p in stack:
                if p is not None:
                    nodes[p][3] = True
            nodes.append([lv, LABEL[lv].format(m.group(1)), m.group(2), False])
            stack.append(len(nodes) - 1)
        elif stack:
            nodes[stack[-1]][2] = join(nodes[stack[-1]][2], s)
        else:
            intro.append(s)

    short = dict(x.split("=", 1) for x in args.l1)
    out = [args.title, f"출처: {args.source}", ""]
    if intro:
        out.append(tidy(" ".join(intro)))
    # 맨 아래 항목마다 상위 문맥을 붙인 한 줄
    path = []
    for i, (lv, label, text, has_child) in enumerate(nodes):
        path = path[:lv] + [None] * max(0, lv - len(path))
        num = label.rstrip(".")
        if lv == 0 and num in short:
            if has_child:
                out.append(f"{label} {tidy(text)}")       # 호 원문은 한 번만
            path = [f"{label} {short[num]}"]
        else:
            path = path[:lv] + [f"{label} {tidy(text)}"]
        if not has_child:
            out.append(" — ".join(p for p in path if p) if lv > 0 or num not in short else f"{label} {tidy(text)}")
    print("\n".join(out))


if __name__ == "__main__":
    main()
