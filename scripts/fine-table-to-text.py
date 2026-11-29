#!/usr/bin/env python3
"""가축전염병 예방법 시행령 [별표 3] 과태료의 부과기준 PDF → 행마다 한 문장인 텍스트 (적재용)

    pdftotext -layout 별표3.pdf b3.txt
    python3 scripts/fine-table-to-text.py b3.txt > 별표3_정리.txt

왜: PDF 표를 그대로 500자씩 자르면 금액 세 개(1회·2회·3회 이상, 단위 만원)가 위반행위·대상자·단위와 떨어진다.
행마다 "위반행위 — 대상자: 1회 위반 50만원, 2회 위반 200만원, 3회 이상 위반 300만원 (근거: 법 제60조제3항제3호)"
한 줄로 만든다. 칸 안에서 끊긴 한글은 붙이고(HWP 표는 글자 단위로 줄을 바꾼다), 한 줄 안의 여러 칸 공백은 하나로 줄인다.
1. 일반기준(가중·감경)은 문단 그대로 둔다.
"""
import re
import sys

AMOUNTS = re.compile(r"\s{2,}(\d[\d,]*)\s+(\d[\d,]*)\s+(\d[\d,]*)\s*$")
# 근거 법조문 칸: "법 제60조", "제2항제3호의7"처럼 조·항·호 번호만 (위반행위 칸의 "제3항을 위반하여 …"는 아님)
LAWREF = re.compile(r"^(법\s*제\d+조(의\d+)?|제\d+항(제\d+호(의\d+)?)?)$")
MAIN = re.compile(r"^([가-힣])\.\s*(.*)$")
SUB = re.compile(r"^(\d+)\)\s*(.*)$")
SUBSUB = re.compile(r"^([가-힣])\)\s*(.*)$")


def join(a: str, b: str) -> str:
    """칸 안 줄바꿈 잇기: 한글-한글이면 붙이고, 아니면 공백 하나"""
    if not a:
        return b
    if not b:
        return a
    if re.search(r"[가-힣ㆍ·「」]$", a) and re.match(r"^[가-힣ㆍ·」]", b):
        return a + b
    return a + " " + b


def tidy(s: str) -> str:
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"([가-힣])(경우|때)(?=$|[\s,.)])", r"\1 \2", s)   # 줄바꿈으로 붙은 "않은경우" → "않은 경우"
    return s


def won(v: str) -> str:
    return f"{v}만원"


def main(path: str) -> None:
    raw = open(path, encoding="utf-8").read().replace("\f", "\n")
    lines = raw.split("\n")
    head, rest = [], []
    in_detail = False
    for ln in lines:
        if re.match(r"^\s*2\.\s*개별기준", ln):
            in_detail = True
            continue
        (rest if in_detail else head).append(ln)

    out = []
    # 머리말·일반기준: 빈 줄·쪽 머리글 정리 후 문단으로
    title = next((l.strip() for l in head if "별표 3" in l), "")
    eff = next((l.strip() for l in head if "시행일" in l), "")
    out.append("가축전염병 예방법 시행령 [별표 3] 과태료의 부과기준(제16조 관련)")
    rev = re.search(r"<개정[^>]*>", title)
    eff_d = re.search(r"시행일:\s*([\d.\s]+?)\.?\]", eff)
    out.append(f"출처: 국가법령정보센터(law.go.kr) 별표 파일, {rev.group(0) if rev else ''} 시행 {eff_d.group(1).strip() + '.' if eff_d else ''}".strip())
    out.append("금액 단위: 만원. 1회·2회·3회 이상은 최근 3년간 같은 위반행위로 과태료 부과처분을 받은 횟수 기준이다.")
    out.append("")
    gen, buf = [], ""
    for ln in head:
        s = ln.strip()
        if not s or "별표 3" in s or s.startswith("[시행일") or s.startswith("러목") or "과태료의 부과기준" in s:
            continue
        if re.match(r"^(\d\.|[가-힣]\.|\d+\))\s", s):
            if buf:
                gen.append(tidy(buf))
            buf = s
        else:
            buf = join(buf, s)
    if buf:
        gen.append(tidy(buf))
    out.append("1. 일반기준")
    out.extend(g for g in gen if not g.startswith("1. 일반기준"))
    out.append("")
    out.append("2. 개별기준 (위반행위 — 대상자: 1회·2회·3회 이상 위반 시 과태료, 단위 만원)")

    # 개별기준 표 파싱
    nodes = []          # 금액이 붙은 행: (main, sub, subsub, amounts, law)
    main_t = sub_t = subsub_t = ""
    main_id = sub_id = subsub_id = ""
    law = ""
    level = None        # 지금 이어 붙이는 칸: main/sub/subsub

    pending = None      # 금액은 그 줄에서 바로 내보내지 않는다: 아래로 이어지는 칸 글자·조문 둘째 줄을 다 모은 뒤
                        # 다음 항목이 시작될 때(또는 끝에서) 내보낸다

    def flush():
        nonlocal pending
        if pending:
            nodes.append((f"{main_id}. {tidy(main_t)}", f"{sub_id}) {tidy(sub_t)}" if sub_id else "",
                          f"{subsub_id}) {tidy(subsub_t)}" if subsub_id else "", pending, tidy(law)))
            pending = None

    for ln in rest:
        if not ln.strip() or "단위: 만원" in ln or "과태료 부과금액" in ln or re.search(r"위반행위\s+근거", ln) or re.match(r"^\s*위반\s+위반", ln):
            continue
        if ln.strip().startswith("■") or ln.strip().startswith("[시행일"):
            continue
        amts = None
        m = AMOUNTS.search(ln)
        if m:
            amts = m.groups()
            ln = ln[: m.start()]
        # 칸 나누기: 두 칸 이상 공백
        cells = [c for c in re.split(r"\s{2,}", ln.strip()) if c]
        text_cells = [c for c in cells if not LAWREF.match(c)]
        text = " ".join(text_cells)
        mm, ms, mss = MAIN.match(text), SUB.match(text), SUBSUB.match(text)
        if mm or ms or (mss and sub_id):
            flush()     # 새 항목이 시작되면 앞 행을 내보낸다
        for c in cells:
            if LAWREF.match(c) and not mm:
                law = join(law, c)
        if mm and not ms:
            main_id, main_t = mm.group(1), mm.group(2)
            sub_id = sub_t = subsub_id = subsub_t = ""
            law = " ".join(c for c in cells if LAWREF.match(c))
            level = "main"
        elif ms:
            sub_id, sub_t = ms.group(1), ms.group(2)
            subsub_id = subsub_t = ""
            level = "sub"
        elif mss and sub_id:
            subsub_id, subsub_t = mss.group(1), mss.group(2)
            level = "subsub"
        elif text:
            if level == "main":
                main_t = join(main_t, text)
            elif level == "sub":
                sub_t = join(sub_t, text)
            elif level == "subsub":
                subsub_t = join(subsub_t, text)
        if amts:
            pending = amts
    flush()

    for main_s, sub_s, subsub_s, (a1, a2, a3), law_s in nodes:
        who = " — ".join(x for x in (sub_s, subsub_s) if x)
        desc = f"{main_s}" + (f" — {who}" if who else "")
        out.append(f"{desc}: 1회 위반 {won(a1)}, 2회 위반 {won(a2)}, 3회 이상 위반 {won(a3)}" + (f" (근거: {law_s})" if law_s else ""))
    print("\n".join(out))
    print(f"[행 {len(nodes)}개]", file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1])
