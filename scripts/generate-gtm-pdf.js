const puppeteer = require('puppeteer');
const path = require('path');

const html = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>FarmFlow GTM & Sales Plan</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@300;400;500;600;700;900&display=swap" rel="stylesheet">
<style>
  :root {
    --green-dark: #1a472a;
    --green-mid: #2d6a4f;
    --green-light: #52b788;
    --green-pale: #d8f3dc;
    --orange: #f77f00;
    --orange-light: #fff3e0;
    --gray-dark: #1a1a2e;
    --gray-mid: #4a4a6a;
    --gray-light: #f4f6f9;
    --white: #ffffff;
    --red-soft: #fff0f0;
    --red: #c0392b;
    --blue-soft: #eef3ff;
    --blue: #2563eb;
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }

  body {
    font-family: 'Noto Sans KR', 'Malgun Gothic', '맑은 고딕', sans-serif;
    color: var(--gray-dark);
    background: white;
    font-size: 10px;
    line-height: 1.6;
  }

  /* ── COVER ── */
  .cover {
    width: 210mm;
    min-height: 297mm;
    background: linear-gradient(160deg, var(--green-dark) 0%, var(--green-mid) 55%, var(--green-light) 100%);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 60px 64px;
    color: white;
    page-break-after: always;
    position: relative;
    overflow: hidden;
  }

  .cover::before {
    content: '';
    position: absolute;
    top: -80px; right: -80px;
    width: 320px; height: 320px;
    border-radius: 50%;
    background: rgba(255,255,255,0.06);
  }
  .cover::after {
    content: '';
    position: absolute;
    bottom: -60px; left: -60px;
    width: 240px; height: 240px;
    border-radius: 50%;
    background: rgba(255,255,255,0.05);
  }

  .cover-logo {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .cover-logo-icon {
    width: 48px; height: 48px;
    background: rgba(255,255,255,0.2);
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 24px;
  }

  .cover-logo-text {
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.5px;
  }

  .cover-logo-sub {
    font-size: 11px;
    opacity: 0.7;
    margin-top: 2px;
  }

  .cover-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 60px 0 40px;
  }

  .cover-tag {
    display: inline-block;
    background: rgba(255,255,255,0.18);
    border: 1px solid rgba(255,255,255,0.3);
    border-radius: 20px;
    padding: 5px 16px;
    font-size: 11px;
    font-weight: 500;
    margin-bottom: 20px;
    letter-spacing: 0.3px;
  }

  .cover-title {
    font-size: 40px;
    font-weight: 900;
    line-height: 1.2;
    letter-spacing: -1px;
    margin-bottom: 8px;
  }

  .cover-title span {
    color: #a7f3d0;
  }

  .cover-subtitle {
    font-size: 18px;
    font-weight: 300;
    opacity: 0.85;
    margin-bottom: 36px;
    letter-spacing: -0.3px;
  }

  .cover-divider {
    width: 60px; height: 3px;
    background: rgba(255,255,255,0.5);
    border-radius: 2px;
    margin-bottom: 28px;
  }

  .cover-desc {
    font-size: 13px;
    opacity: 0.8;
    line-height: 1.8;
    max-width: 480px;
  }

  .cover-stats {
    display: flex;
    gap: 40px;
  }

  .cover-stat {
    text-align: center;
  }

  .cover-stat-num {
    font-size: 28px;
    font-weight: 700;
    color: #a7f3d0;
  }

  .cover-stat-label {
    font-size: 10px;
    opacity: 0.7;
    margin-top: 4px;
  }

  .cover-footer {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    opacity: 0.6;
    font-size: 10px;
  }

  /* ── PAGES ── */
  .page {
    width: 210mm;
    min-height: 297mm;
    padding: 44px 48px;
    page-break-after: always;
    position: relative;
  }

  .page:last-child {
    page-break-after: avoid;
  }

  /* ── PAGE HEADER ── */
  .page-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 28px;
    padding-bottom: 14px;
    border-bottom: 2px solid var(--green-pale);
  }

  .page-header-left {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .page-header-dot {
    width: 10px; height: 10px;
    background: var(--green-mid);
    border-radius: 50%;
  }

  .page-header-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--green-dark);
    letter-spacing: -0.3px;
  }

  .page-header-logo {
    font-size: 11px;
    font-weight: 600;
    color: var(--green-mid);
    opacity: 0.7;
  }

  /* ── SECTION TITLE ── */
  .section-num {
    font-size: 9px;
    font-weight: 600;
    color: var(--green-light);
    letter-spacing: 2px;
    text-transform: uppercase;
    margin-bottom: 4px;
  }

  .section-title {
    font-size: 22px;
    font-weight: 800;
    color: var(--green-dark);
    letter-spacing: -0.8px;
    line-height: 1.2;
    margin-bottom: 6px;
  }

  .section-title span {
    color: var(--green-light);
  }

  .section-desc {
    font-size: 11px;
    color: var(--gray-mid);
    line-height: 1.7;
    margin-bottom: 24px;
  }

  /* ── HIGHLIGHT BOX ── */
  .highlight-box {
    background: linear-gradient(135deg, var(--green-dark) 0%, var(--green-mid) 100%);
    border-radius: 12px;
    padding: 20px 24px;
    color: white;
    margin-bottom: 20px;
  }

  .highlight-box-label {
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 2px;
    opacity: 0.7;
    margin-bottom: 6px;
    text-transform: uppercase;
  }

  .highlight-box-text {
    font-size: 14px;
    font-weight: 600;
    line-height: 1.5;
  }

  /* ── STAT CARDS ── */
  .stat-row {
    display: flex;
    gap: 12px;
    margin-bottom: 20px;
  }

  .stat-card {
    flex: 1;
    background: var(--gray-light);
    border-radius: 10px;
    padding: 14px 16px;
    border-top: 3px solid var(--green-light);
  }

  .stat-card.orange { border-top-color: var(--orange); }
  .stat-card.blue { border-top-color: var(--blue); }
  .stat-card.red { border-top-color: var(--red); }

  .stat-card-num {
    font-size: 22px;
    font-weight: 800;
    color: var(--green-dark);
    letter-spacing: -1px;
  }

  .stat-card.orange .stat-card-num { color: var(--orange); }
  .stat-card.blue .stat-card-num { color: var(--blue); }
  .stat-card.red .stat-card-num { color: var(--red); }

  .stat-card-label {
    font-size: 9px;
    color: var(--gray-mid);
    margin-top: 3px;
  }

  /* ── TABLE ── */
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 10px;
    margin-bottom: 16px;
  }

  thead {
    background: var(--green-dark);
    color: white;
  }

  thead th {
    padding: 10px 12px;
    text-align: left;
    font-weight: 600;
    font-size: 9.5px;
    letter-spacing: 0.2px;
  }

  thead th:first-child { border-radius: 6px 0 0 0; }
  thead th:last-child { border-radius: 0 6px 0 0; }

  tbody tr:nth-child(even) { background: var(--gray-light); }
  tbody tr:nth-child(odd) { background: white; }

  tbody td {
    padding: 9px 12px;
    border-bottom: 1px solid #e8ecf0;
    color: var(--gray-dark);
    vertical-align: top;
  }

  tbody td strong { color: var(--green-dark); }

  tbody tr:last-child td { border-bottom: none; }

  .table-highlight { background: var(--green-pale) !important; font-weight: 700; }

  /* ── PAIN POINTS ── */
  .pain-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    margin-bottom: 20px;
  }

  .pain-card {
    background: white;
    border: 1px solid #e0e7ef;
    border-radius: 10px;
    padding: 16px;
    border-left: 4px solid var(--orange);
  }

  .pain-card-icon {
    font-size: 18px;
    margin-bottom: 8px;
  }

  .pain-card-title {
    font-size: 11px;
    font-weight: 700;
    color: var(--gray-dark);
    margin-bottom: 5px;
  }

  .pain-card-body {
    font-size: 9.5px;
    color: var(--gray-mid);
    line-height: 1.6;
  }

  /* ── GTM PILLARS ── */
  .pillar-row {
    display: flex;
    gap: 10px;
    margin-bottom: 14px;
  }

  .pillar {
    flex: 1;
    border-radius: 10px;
    padding: 14px;
    text-align: center;
  }

  .pillar.green { background: var(--green-pale); }
  .pillar.orange { background: var(--orange-light); }
  .pillar.blue { background: var(--blue-soft); }
  .pillar.red { background: var(--red-soft); }

  .pillar-icon { font-size: 20px; margin-bottom: 6px; }

  .pillar-title {
    font-size: 10px;
    font-weight: 700;
    color: var(--green-dark);
    margin-bottom: 5px;
  }

  .pillar.orange .pillar-title { color: #b45309; }
  .pillar.blue .pillar-title { color: var(--blue); }
  .pillar.red .pillar-title { color: var(--red); }

  .pillar-body {
    font-size: 9px;
    color: var(--gray-mid);
    line-height: 1.6;
  }

  /* ── STATUS BADGE ── */
  .badge {
    display: inline-block;
    border-radius: 20px;
    padding: 2px 10px;
    font-size: 9px;
    font-weight: 600;
  }

  .badge-green { background: var(--green-pale); color: var(--green-dark); }
  .badge-red { background: var(--red-soft); color: var(--red); }
  .badge-orange { background: var(--orange-light); color: #b45309; }
  .badge-blue { background: var(--blue-soft); color: var(--blue); }

  /* ── PHASE BLOCK ── */
  .phase-block {
    background: var(--gray-light);
    border-radius: 10px;
    padding: 16px 20px;
    margin-bottom: 12px;
    border-left: 4px solid var(--green-light);
  }

  .phase-block.phase2 { border-left-color: var(--orange); }
  .phase-block.phase3 { border-left-color: var(--blue); }

  .phase-header {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 8px;
  }

  .phase-num {
    background: var(--green-dark);
    color: white;
    border-radius: 6px;
    padding: 3px 10px;
    font-size: 9px;
    font-weight: 700;
  }

  .phase-block.phase2 .phase-num { background: var(--orange); }
  .phase-block.phase3 .phase-num { background: var(--blue); }

  .phase-title {
    font-size: 12px;
    font-weight: 700;
    color: var(--gray-dark);
  }

  .phase-period {
    margin-left: auto;
    font-size: 9px;
    color: var(--gray-mid);
    font-weight: 500;
  }

  .phase-body {
    font-size: 9.5px;
    color: var(--gray-mid);
    line-height: 1.7;
  }

  .phase-body ul {
    padding-left: 16px;
  }

  .phase-body ul li {
    margin-bottom: 3px;
  }

  /* ── PROCESS FLOW ── */
  .process-flow {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
    margin: 16px 0;
  }

  .process-step {
    background: var(--green-dark);
    color: white;
    border-radius: 6px;
    padding: 6px 12px;
    font-size: 9px;
    font-weight: 600;
    text-align: center;
    white-space: nowrap;
  }

  .process-arrow {
    color: var(--green-light);
    font-size: 14px;
    font-weight: 300;
  }

  /* ── REVENUE CHART ── */
  .revenue-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 10px;
  }

  .revenue-label {
    width: 60px;
    font-size: 10px;
    font-weight: 700;
    color: var(--green-dark);
    flex-shrink: 0;
  }

  .revenue-bar-bg {
    flex: 1;
    height: 20px;
    background: var(--gray-light);
    border-radius: 4px;
    overflow: hidden;
  }

  .revenue-bar {
    height: 100%;
    background: linear-gradient(90deg, var(--green-mid), var(--green-light));
    border-radius: 4px;
    display: flex;
    align-items: center;
    padding-left: 8px;
    font-size: 9px;
    font-weight: 600;
    color: white;
    transition: width 0.3s;
  }

  .revenue-amt {
    width: 70px;
    text-align: right;
    font-size: 10px;
    font-weight: 700;
    color: var(--green-dark);
    flex-shrink: 0;
  }

  /* ── KPI TABLE ── */
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
    margin-bottom: 16px;
  }

  .kpi-card {
    background: var(--green-pale);
    border-radius: 8px;
    padding: 12px;
    text-align: center;
  }

  .kpi-value {
    font-size: 18px;
    font-weight: 800;
    color: var(--green-dark);
    letter-spacing: -0.5px;
  }

  .kpi-label {
    font-size: 8.5px;
    color: var(--green-mid);
    margin-top: 3px;
    line-height: 1.4;
  }

  /* ── TARGET TABLE ── */
  .target-card {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    background: white;
    border: 1px solid #e0e7ef;
    border-radius: 10px;
    padding: 12px 16px;
    margin-bottom: 10px;
  }

  .target-rank {
    width: 28px; height: 28px;
    background: var(--green-dark);
    color: white;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 800;
    flex-shrink: 0;
  }

  .target-rank.rank2 { background: var(--orange); }
  .target-rank.rank3 { background: var(--blue); }
  .target-rank.rank4 { background: var(--gray-mid); }

  .target-name {
    font-size: 12px;
    font-weight: 700;
    color: var(--green-dark);
    margin-bottom: 3px;
  }

  .target-reason {
    font-size: 9.5px;
    color: var(--gray-mid);
    line-height: 1.5;
  }

  /* ── TOC ── */
  .toc-item {
    display: flex;
    align-items: center;
    padding: 10px 0;
    border-bottom: 1px dashed #dde4ed;
  }

  .toc-num {
    width: 28px; height: 28px;
    background: var(--green-dark);
    color: white;
    border-radius: 6px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 700;
    flex-shrink: 0;
    margin-right: 14px;
  }

  .toc-title {
    font-size: 12px;
    font-weight: 600;
    color: var(--gray-dark);
    flex: 1;
  }

  .toc-dots {
    flex: 1;
    border-bottom: 1px dotted #c0cdd9;
    margin: 0 12px;
    height: 1px;
    align-self: flex-end;
    margin-bottom: 4px;
  }

  .toc-page {
    font-size: 11px;
    font-weight: 700;
    color: var(--green-mid);
    width: 20px;
    text-align: right;
  }

  /* ── EXEC SUMMARY ── */
  .exec-quote {
    background: var(--green-dark);
    color: white;
    border-radius: 12px;
    padding: 20px 24px;
    margin: 20px 0;
    position: relative;
  }

  .exec-quote::before {
    content: '"';
    position: absolute;
    top: -8px; left: 16px;
    font-size: 60px;
    color: rgba(255,255,255,0.2);
    line-height: 1;
    font-family: serif;
  }

  .exec-quote-text {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.6;
    padding-top: 12px;
  }

  .exec-quote-sub {
    font-size: 10px;
    opacity: 0.7;
    margin-top: 8px;
  }

  /* ── DIVIDER ── */
  .divider {
    height: 1px;
    background: var(--green-pale);
    margin: 18px 0;
  }

  .section-divider {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 20px 0 16px;
  }

  .section-divider-text {
    font-size: 10px;
    font-weight: 700;
    color: var(--green-mid);
    white-space: nowrap;
  }

  .section-divider-line {
    flex: 1;
    height: 1px;
    background: var(--green-pale);
  }

  /* ── FOOTNOTE ── */
  .footnote {
    position: absolute;
    bottom: 32px; left: 48px; right: 48px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-top: 12px;
    border-top: 1px solid var(--green-pale);
    font-size: 8.5px;
    color: #a0aec0;
  }

  /* ── NETWORK EFFECT ── */
  .network-box {
    background: var(--blue-soft);
    border-radius: 10px;
    padding: 16px 20px;
    border-left: 4px solid var(--blue);
    margin-bottom: 14px;
  }

  .network-title {
    font-size: 11px;
    font-weight: 700;
    color: var(--blue);
    margin-bottom: 6px;
  }

  .network-body {
    font-size: 9.5px;
    color: var(--gray-mid);
    line-height: 1.7;
  }

  /* ── DIFF TABLE ── */
  .diff-grid {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 10px;
    margin-bottom: 16px;
  }

  .diff-card {
    border-radius: 10px;
    padding: 14px;
    text-align: center;
  }

  .diff-card.us {
    background: var(--green-pale);
    border: 2px solid var(--green-light);
  }

  .diff-card.them {
    background: var(--red-soft);
    border: 1px solid #fecaca;
  }

  .diff-card-label {
    font-size: 9px;
    font-weight: 700;
    margin-bottom: 8px;
    text-transform: uppercase;
    letter-spacing: 1px;
  }

  .diff-card.us .diff-card-label { color: var(--green-dark); }
  .diff-card.them .diff-card-label { color: var(--red); }

  .diff-item {
    font-size: 9.5px;
    padding: 4px 0;
    border-bottom: 1px solid rgba(0,0,0,0.05);
    line-height: 1.4;
  }

  .diff-item:last-child { border-bottom: none; }

  @media print {
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head>
<body>

<!-- ══════════════════════════════════════════
     COVER PAGE
══════════════════════════════════════════ -->
<div class="cover">
  <div class="cover-logo">
    <div class="cover-logo-icon">🌾</div>
    <div>
      <div class="cover-logo-text">팜플 FarmFlow</div>
      <div class="cover-logo-sub">AI 가축방역 관리 플랫폼</div>
    </div>
  </div>

  <div class="cover-body">
    <div class="cover-tag">🎯 전략 문서 · 기밀</div>
    <div class="cover-title">가축계열화사업자<br>대상 <span>GTM 전략</span><br>&amp; 세일즈 플랜</div>
    <div class="cover-subtitle">Go-To-Market Strategy &amp; B2B Sales Playbook</div>
    <div class="cover-divider"></div>
    <div class="cover-desc">
      하림·마니커·선진·팜스코 등 가축계열화사업자를 핵심 고객으로 삼아<br>
      계약 농가 전체의 방역 관리를 디지털화하는 B2B 엔터프라이즈 전략.<br>
      1개 계약 = 수백~수천 계약 농가 접근이라는 레버리지를 극대화한다.
    </div>
  </div>

  <div>
    <div class="cover-stats">
      <div class="cover-stat">
        <div class="cover-stat-num">35,000+</div>
        <div class="cover-stat-label">총 타깃 계약 농가 수</div>
      </div>
      <div class="cover-stat">
        <div class="cover-stat-num">50개사</div>
        <div class="cover-stat-label">주요 계열화사업자</div>
      </div>
      <div class="cover-stat">
        <div class="cover-stat-num">24억↑</div>
        <div class="cover-stat-label">5년차 ARR 목표</div>
      </div>
    </div>
    <br>
    <div class="cover-footer">
      <span>FarmFlow Confidential · Internal Use Only</span>
      <span>2026년 5월 · Version 1.0</span>
    </div>
  </div>
</div>


<!-- ══════════════════════════════════════════
     PAGE 2: TOC + EXEC SUMMARY
══════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="page-header-left">
      <div class="page-header-dot"></div>
      <div class="page-header-title">목차 &amp; Executive Summary</div>
    </div>
    <div class="page-header-logo">팜플 FarmFlow</div>
  </div>

  <div style="display:grid; grid-template-columns: 1fr 1fr; gap: 32px;">
    <!-- TOC -->
    <div>
      <div class="section-num">TABLE OF CONTENTS</div>
      <div class="section-title" style="font-size:18px;">목차</div>
      <br>
      <div class="toc-item">
        <div class="toc-num">1</div>
        <div class="toc-title">시장 분석 — 가축계열화사업자</div>
        <div class="toc-dots"></div>
        <div class="toc-page">3</div>
      </div>
      <div class="toc-item">
        <div class="toc-num">2</div>
        <div class="toc-title">고객 페인포인트 &amp; 가치 제안</div>
        <div class="toc-dots"></div>
        <div class="toc-page">4</div>
      </div>
      <div class="toc-item">
        <div class="toc-num">3</div>
        <div class="toc-title">GTM 전략 프레임워크</div>
        <div class="toc-dots"></div>
        <div class="toc-page">5</div>
      </div>
      <div class="toc-item">
        <div class="toc-num">4</div>
        <div class="toc-title">차별화 포지셔닝</div>
        <div class="toc-dots"></div>
        <div class="toc-page">6</div>
      </div>
      <div class="toc-item">
        <div class="toc-num">5</div>
        <div class="toc-title">가격 전략</div>
        <div class="toc-dots"></div>
        <div class="toc-page">7</div>
      </div>
      <div class="toc-item">
        <div class="toc-num">6</div>
        <div class="toc-title">매출 추정 (Year 1~5)</div>
        <div class="toc-dots"></div>
        <div class="toc-page">8</div>
      </div>
      <div class="toc-item">
        <div class="toc-num">7</div>
        <div class="toc-title">세일즈 플레이북</div>
        <div class="toc-dots"></div>
        <div class="toc-page">9</div>
      </div>
      <div class="toc-item">
        <div class="toc-num">8</div>
        <div class="toc-title">우선 타깃 &amp; 실행 로드맵</div>
        <div class="toc-dots"></div>
        <div class="toc-page">10</div>
      </div>
    </div>

    <!-- Exec Summary -->
    <div>
      <div class="section-num">EXECUTIVE SUMMARY</div>
      <div class="section-title" style="font-size:18px;">한 줄 요약</div>
      <br>
      <div class="exec-quote">
        <div class="exec-quote-text">
          계약 농가 한 곳이 AI에 걸리면 계열화사업자의 공급망이 흔들립니다.
          팜플은 계약 농가 전체의 방역 이력을 실시간으로 보여주는
          계열화사업자용 방역 관제 플랫폼입니다.
        </div>
        <div class="exec-quote-sub">핵심 가치 제안 · Core Value Proposition</div>
      </div>

      <div class="stat-row">
        <div class="stat-card">
          <div class="stat-card-num">B2B</div>
          <div class="stat-card-label">계열화사업자 → 계약 농가<br>플랫폼 비용 전가 구조</div>
        </div>
        <div class="stat-card orange">
          <div class="stat-card-num">10,000~<br>15,000원</div>
          <div class="stat-card-label">농가 1호당 월정액<br>(계열화사업자 지불)</div>
        </div>
      </div>

      <div class="stat-row">
        <div class="stat-card blue">
          <div class="stat-card-num">3~6개월</div>
          <div class="stat-card-label">B2B 세일즈 사이클<br>(파일럿 → 본계약)</div>
        </div>
        <div class="stat-card">
          <div class="stat-card-num">90%+</div>
          <div class="stat-card-label">목표 계약 갱신율<br>(강력한 데이터 락인)</div>
        </div>
      </div>
    </div>
  </div>

  <div class="footnote">
    <span>팜플 FarmFlow · GTM &amp; Sales Plan 2026</span>
    <span>CONFIDENTIAL</span>
  </div>
</div>


<!-- ══════════════════════════════════════════
     PAGE 3: 시장 분석
══════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="page-header-left">
      <div class="page-header-dot"></div>
      <div class="page-header-title">01 · 시장 분석 — 가축계열화사업자</div>
    </div>
    <div class="page-header-logo">팜플 FarmFlow</div>
  </div>

  <div class="section-num">MARKET ANALYSIS</div>
  <div class="section-title">가축계열화 <span>시장 구조</span></div>
  <div class="section-desc">
    가축계열화사업자는 병아리·사료·수의 지원을 제공하고 완성품을 매입하는 수직통합 구조를 운영한다.
    한국 육계 생산의 약 85%, 양돈의 약 40%가 이 계열화 방식으로 생산되며,
    상위 10개사가 닭고기 시장의 약 80%를 점유한다.
  </div>

  <div class="stat-row">
    <div class="stat-card">
      <div class="stat-card-num">~50개사</div>
      <div class="stat-card-label">전국 주요 가축계열화사업자</div>
    </div>
    <div class="stat-card orange">
      <div class="stat-card-num">35,000+</div>
      <div class="stat-card-label">총 계약 농가 수 (TAM)</div>
    </div>
    <div class="stat-card blue">
      <div class="stat-card-num">85%</div>
      <div class="stat-card-label">한국 육계 생산 중<br>계열화 비중</div>
    </div>
    <div class="stat-card">
      <div class="stat-card-num">1社 계약<br>= N농가</div>
      <div class="stat-card-label">단일 계약으로<br>수백~수천 농가 확보</div>
    </div>
  </div>

  <div class="section-divider">
    <div class="section-divider-text">주요 계열화사업자 현황</div>
    <div class="section-divider-line"></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>축종</th>
        <th>주요 사업자</th>
        <th>추정 계약 농가</th>
        <th>세일즈 우선순위</th>
        <th>특이사항</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td rowspan="5"><strong>닭 (육계)</strong></td>
        <td>하림</td>
        <td>~1,200호</td>
        <td><span class="badge badge-orange">2순위</span></td>
        <td>최대형, 인하우스 개발 여력 있음</td>
      </tr>
      <tr>
        <td><strong>마니커</strong></td>
        <td>~500호</td>
        <td><span class="badge badge-green">★ 1순위</span></td>
        <td>중형, 빠른 의사결정 가능</td>
      </tr>
      <tr>
        <td><strong>올품</strong></td>
        <td>~300호</td>
        <td><span class="badge badge-green">★ 1순위</span></td>
        <td>중형, 친환경 방역 관심</td>
      </tr>
      <tr>
        <td><strong>참프레</strong></td>
        <td>~300호</td>
        <td><span class="badge badge-green">★ 1순위</span></td>
        <td>친환경 브랜드 → 문서화 수요 높음</td>
      </tr>
      <tr>
        <td>체리부로, 동우팜투테이블</td>
        <td>각 300~600호</td>
        <td><span class="badge badge-blue">3순위</span></td>
        <td>2차 확장 대상</td>
      </tr>
      <tr>
        <td>오리</td>
        <td>하림, 주원산오리</td>
        <td>각 200~400호</td>
        <td><span class="badge badge-orange">2순위</span></td>
        <td>HPAI 취약 → 방역 민감도 최고</td>
      </tr>
      <tr>
        <td rowspan="3"><strong>돼지</strong></td>
        <td>선진</td>
        <td>~1,200호</td>
        <td><span class="badge badge-orange">2순위</span></td>
        <td>대형, 스마트팜 관심도 높음</td>
      </tr>
      <tr>
        <td><strong>이지바이오</strong></td>
        <td>~500호</td>
        <td><span class="badge badge-green">★ 1순위</span></td>
        <td>중형, 방역 시스템 미비 가능성</td>
      </tr>
      <tr>
        <td>팜스코, 우성사료</td>
        <td>각 400~800호</td>
        <td><span class="badge badge-blue">3순위</span></td>
        <td>2차 확장 대상</td>
      </tr>
    </tbody>
  </table>

  <div class="highlight-box">
    <div class="highlight-box-label">전략적 인사이트</div>
    <div class="highlight-box-text">
      중형 계열화사업자(100~500 계약 농가)가 최우선 타깃. 최대형(하림·CJ 등)은 인하우스 솔루션 개발 여력이 있어 세일즈 사이클이 길고, 영세 소형사는 예산이 작다. 중형사는 의사결정이 빠르고 방역 디지털화 필요성이 높다.
    </div>
  </div>

  <div class="footnote">
    <span>팜플 FarmFlow · GTM &amp; Sales Plan 2026</span>
    <span>3 / 10</span>
  </div>
</div>


<!-- ══════════════════════════════════════════
     PAGE 4: 고객 페인포인트 & 가치 제안
══════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="page-header-left">
      <div class="page-header-dot"></div>
      <div class="page-header-title">02 · 고객 페인포인트 &amp; 가치 제안</div>
    </div>
    <div class="page-header-logo">팜플 FarmFlow</div>
  </div>

  <div class="section-num">PAIN POINTS & VALUE PROPOSITION</div>
  <div class="section-title">계열화사업자가 <span>돈을 내는 이유</span></div>
  <div class="section-desc">
    계열화사업자는 계약 농가의 방역 실패에 대해 직접적인 공급망·재무 리스크를 진다.
    팜플은 이 리스크를 데이터로 가시화하고 선제적으로 관리할 수 있게 한다.
  </div>

  <div class="pain-grid">
    <div class="pain-card">
      <div class="pain-card-icon">⚠️</div>
      <div class="pain-card-title">공급망 리스크 집중도 극심</div>
      <div class="pain-card-body">
        AI·FMD 1건 발생 → 해당 농가 물량 전량 손실 → 도계장 라인 중단.
        하림 기준 AI 대유행 시 분기 매출 수천억 타격. 계약 농가 방역 부실 =
        사업자의 공급망 위기. 이 리스크는 <strong>보험료 개념</strong>으로 월 1.5만원이 설득된다.
      </div>
    </div>
    <div class="pain-card">
      <div class="pain-card-icon">👁️‍🗨️</div>
      <div class="pain-card-title">방역 관리 사각지대</div>
      <div class="pain-card-body">
        전속 수의사·담당 직원이 월 1~2회 현장 방문 → 나머지 29일은 블랙박스.
        농가가 방역 기록을 직접 작성 → 조작·누락 가능성 상존.
        정부 감사 시 계열화사업자도 연대 책임 가능성.
      </div>
    </div>
    <div class="pain-card" style="border-left-color: var(--blue);">
      <div class="pain-card-icon">💰</div>
      <div class="pain-card-title">보상금 감액 리스크</div>
      <div class="pain-card-body">
        방역 미흡 판정 시 계약 농가 보상금 감액 → 농가 불만 → 계약 해지.
        방역 우수 입증 시 보상금 최대 100% → 농가 충성도 상승.
        팜플의 방역 기록이 <strong>보상금 산정 근거 자료</strong>로 직접 활용된다.
      </div>
    </div>
    <div class="pain-card" style="border-left-color: var(--green-mid);">
      <div class="pain-card-icon">📋</div>
      <div class="pain-card-title">ESG·HACCP 문서화 수요</div>
      <div class="pain-card-body">
        식품기업으로서 HACCP, SQF 등 국제 인증 갱신 시 공급망 방역 기록 요구.
        대형 마트·수출처 감사 대응에 팜플 기록이 직접 활용.
        ESG 보고서의 <strong>공급망 관리 항목</strong> 증빙 자료로 사용 가능.
      </div>
    </div>
  </div>

  <div class="section-divider">
    <div class="section-divider-text">팜플의 가치 제안 구조</div>
    <div class="section-divider-line"></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>페인포인트</th>
        <th>팜플 솔루션</th>
        <th>계열화사업자 혜택</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>계약 농가 방역 현황 불투명</td>
        <td>실시간 방역 기록 + 이상 징후 알림</td>
        <td>29일 공백 제거, 리스크 조기 감지</td>
      </tr>
      <tr>
        <td>AI·FMD 발생 시 공급망 타격</td>
        <td>차량 이동 추적 + 발생 지역 히트맵</td>
        <td>선제적 격리 조치로 피해 최소화</td>
      </tr>
      <tr>
        <td>보상금 분쟁 시 증빙 자료 없음</td>
        <td>방역 기록 자동 아카이브 + PDF 출력</td>
        <td>보상금 100% 수령 근거 확보</td>
      </tr>
      <tr class="table-highlight">
        <td>HACCP/ESG 공급망 감사 부담</td>
        <td>계약 농가 전체 방역 등급 리포트</td>
        <td>감사 대응 시간 80% 단축</td>
      </tr>
      <tr>
        <td>농가별 수의 방문 관리 비효율</td>
        <td>AI 질의응답 (방역 법령·질병 지식)</td>
        <td>농가 자가 해결률 향상, 수의 콜 감소</td>
      </tr>
    </tbody>
  </table>

  <div class="footnote">
    <span>팜플 FarmFlow · GTM &amp; Sales Plan 2026</span>
    <span>4 / 10</span>
  </div>
</div>


<!-- ══════════════════════════════════════════
     PAGE 5: GTM 전략 프레임워크
══════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="page-header-left">
      <div class="page-header-dot"></div>
      <div class="page-header-title">03 · GTM 전략 프레임워크</div>
    </div>
    <div class="page-header-logo">팜플 FarmFlow</div>
  </div>

  <div class="section-num">GO-TO-MARKET FRAMEWORK</div>
  <div class="section-title">시장 진입 <span>4가지 기반</span></div>
  <div class="section-desc">
    GTM 전략을 떠받치는 네 개의 축 — 수요 충족·PMF·차별화·네트워크 효과.
    각 축의 현재 상태를 냉정히 평가하고 개선 방향을 명확히 한다.
  </div>

  <div class="pillar-row">
    <div class="pillar green">
      <div class="pillar-icon">✅</div>
      <div class="pillar-title">수요 충족 (Needs Fulfillment)</div>
      <div class="pillar-body">
        <strong>현황: 충족됨</strong><br><br>
        가축계열화사업자는 계약 농가 방역 관리에 실질적 비용을 이미 지출(수의 방문·담당자 파견). 팜플은 이 지출 대비 1~5% 수준의 추가 비용으로 29일 공백을 채운다. ROI 설득이 용이한 수요 구조.
      </div>
    </div>
    <div class="pillar orange">
      <div class="pillar-icon">⚡</div>
      <div class="pillar-title">PMF (Product-Market Fit)</div>
      <div class="pillar-body">
        <strong>현황: 진행 중</strong><br><br>
        파일럿 데이터 없음. 방역 기록 디지털화 자체는 검증됐으나 계열화사업자가 "팜플 없으면 안 된다"는 체감은 미증명. 첫 파일럿 3개월이 PMF 검증의 골든타임.
      </div>
    </div>
  </div>
  <div class="pillar-row">
    <div class="pillar blue">
      <div class="pillar-icon">🔗</div>
      <div class="pillar-title">네트워크 효과 (Network Effects)</div>
      <div class="pillar-body">
        <strong>현황: 잠재력 보유</strong><br><br>
        차량 이동 추적 데이터는 참여 농가가 늘수록 정확도 향상. 10개 농가보다 1,000개 농가가 공유할 때 방역 위험 지도가 의미 있어짐. 단일 계열사 파일럿보다 다수 계열사 참여가 네트워크 가치를 폭발시킴.
      </div>
    </div>
    <div class="pillar red">
      <div class="pillar-icon">🎯</div>
      <div class="pillar-title">비즈니스 모델</div>
      <div class="pillar-body">
        <strong>현황: 정의됨, 검증 필요</strong><br><br>
        계열화사업자 → 호당 월정액 SaaS 모델. 농가에게 무료, 사업자가 지불하는 구조. 계열화사업자 입장에서 "방역 관리 툴 구독료" 카테고리로 이미 예산 편성 가능. 단, 실제 결제 의향은 파일럿으로 검증 필요.
      </div>
    </div>
  </div>

  <div class="section-divider">
    <div class="section-divider-text">시장 진입 순서 (지리적 클러스터 전략)</div>
    <div class="section-divider-line"></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>단계</th>
        <th>진입 방식</th>
        <th>목표</th>
        <th>기간</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Phase 1</strong></td>
        <td>중형 계열사 1~2개 무료 파일럿</td>
        <td>PMF 검증, 레퍼런스 확보</td>
        <td>0~6개월</td>
      </tr>
      <tr>
        <td><strong>Phase 2</strong></td>
        <td>파일럿 ROI 리포트로 유사 계열사 영업</td>
        <td>5개사, 2,500 계약 농가</td>
        <td>6~18개월</td>
      </tr>
      <tr>
        <td><strong>Phase 3</strong></td>
        <td>ERP 연동 + 보험사 파트너십</td>
        <td>12개사, 8,000 계약 농가</td>
        <td>18~36개월</td>
      </tr>
      <tr class="table-highlight">
        <td><strong>Phase 4</strong></td>
        <td>하림·CJ 등 대형사 진입 + 수출 농가</td>
        <td>25개사, 20,000 계약 농가</td>
        <td>36~60개월</td>
      </tr>
    </tbody>
  </table>

  <div class="footnote">
    <span>팜플 FarmFlow · GTM &amp; Sales Plan 2026</span>
    <span>5 / 10</span>
  </div>
</div>


<!-- ══════════════════════════════════════════
     PAGE 6: 차별화 포지셔닝
══════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="page-header-left">
      <div class="page-header-dot"></div>
      <div class="page-header-title">04 · 차별화 포지셔닝</div>
    </div>
    <div class="page-header-logo">팜플 FarmFlow</div>
  </div>

  <div class="section-num">COMPETITIVE DIFFERENTIATION</div>
  <div class="section-title">경쟁 대비 <span>팜플의 위치</span></div>
  <div class="section-desc">
    현재 국내 시장에서 "가축계열화사업자 계약 농가 전체 방역 관리"를 전담하는 SaaS는 확인되지 않는다.
    주요 경쟁 대안은 아래 세 범주로 분류된다.
  </div>

  <div class="diff-grid">
    <div class="diff-card us">
      <div class="diff-card-label">🌾 팜플</div>
      <div class="diff-item">✅ 방역 특화 AI RAG (법령·질병·차량 추적)</div>
      <div class="diff-item">✅ 계열화사업자 대시보드 (농가 전체 현황)</div>
      <div class="diff-item">✅ 차량 이동 추적 → 질병 전파 경로 분석</div>
      <div class="diff-item">✅ 농가 무료, 사업자 유료 (도입 장벽 최소)</div>
      <div class="diff-item">✅ 방역 기록 자동 아카이브 (보상금 증빙)</div>
    </div>
    <div class="diff-card them">
      <div class="diff-card-label">📹 DVR·CCTV 업체</div>
      <div class="diff-item">❌ 영상 저장만, 방역 판별 기능 없음</div>
      <div class="diff-item">❌ 계열화사업자용 통합 대시보드 없음</div>
      <div class="diff-item">❌ 차량 이동 추적 불가</div>
      <div class="diff-item">❌ AI 질의응답 없음</div>
      <div class="diff-item">⭕ 영상 증거는 제공 가능</div>
    </div>
    <div class="diff-card them">
      <div class="diff-card-label">📱 수동 기록 / 엑셀</div>
      <div class="diff-item">❌ 실시간 집계 불가</div>
      <div class="diff-item">❌ 농가별 데이터 표준화 불가</div>
      <div class="diff-item">❌ 이상 징후 자동 알림 없음</div>
      <div class="diff-item">❌ HACCP 감사 대응 취약</div>
      <div class="diff-item">⭕ 초기 비용 없음</div>
    </div>
  </div>

  <div class="section-divider">
    <div class="section-divider-text">DVR 반론 대응 — "그냥 CCTV DVR 돌리면 되는 거 아니냐?"</div>
    <div class="section-divider-line"></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>고객 반론</th>
        <th>팜플의 답변</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>"DVR로 영상 찍으면 방역 증거 되는 거 아니냐"</td>
        <td>DVR은 '무엇이 찍혔는지' 모른다. 팜플은 방역 행위를 분류·타임스탬프·기록하여 보상금 심사에 바로 제출 가능한 리포트를 생성한다. DVR 영상 300일치를 직접 검토하는 건 현실적으로 불가능.</td>
      </tr>
      <tr>
        <td>"계약 농가 수백 곳에 DVR 다 달면 되지"</td>
        <td>DVR 장비비 + 설치비 + 영상 저장 비용 = 호당 수백만 원 초기 투자. 팜플은 기존 스마트폰으로 월 1.5만원. TCO 비교 시 팜플이 압도적으로 낮음.</td>
      </tr>
      <tr class="table-highlight">
        <td>"농가마다 데이터가 따로 놀 것 같다"</td>
        <td>팜플은 계열화사업자 계정 하나로 계약 농가 전체를 조망. DVR은 농가별 영상 서버가 분리되어 계열사 수준 집계 자체가 불가능.</td>
      </tr>
      <tr>
        <td>"SKT 리브케어나 KT 스마트팜이 있지 않냐"</td>
        <td>SKT LiveCare = 개별 소 건강 모니터링 (LoRa 센서). KT CCTV = 일반 보안 카메라. 둘 다 방역 법령 기록·계열화사업자 관제·차량 추적 기능 없음. 직접 경쟁 제품 아님.</td>
      </tr>
    </tbody>
  </table>

  <div class="network-box">
    <div class="network-title">🔗 네트워크 효과 — 진짜 해자 (Moat)</div>
    <div class="network-body">
      차량 이동 추적 데이터는 <strong>참여 농가 수에 비례해 가치가 기하급수적으로 증가</strong>한다 (메칼프의 법칙).
      A 계열사 차량이 B 계열사 농가를 방문한 이동 기록은 두 계열사가 모두 팜플에 있어야 교차 분석이 가능하다.
      이 데이터 네트워크는 후발 진입자가 모방할 수 없는 진입 장벽이 된다.
      DVR·엑셀·경쟁 앱은 이 구조 자체를 복제할 수 없다.
    </div>
  </div>

  <div class="footnote">
    <span>팜플 FarmFlow · GTM &amp; Sales Plan 2026</span>
    <span>6 / 10</span>
  </div>
</div>


<!-- ══════════════════════════════════════════
     PAGE 7: 가격 전략
══════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="page-header-left">
      <div class="page-header-dot"></div>
      <div class="page-header-title">05 · 가격 전략</div>
    </div>
    <div class="page-header-logo">팜플 FarmFlow</div>
  </div>

  <div class="section-num">PRICING STRATEGY</div>
  <div class="section-title">계열화사업자 <span>SaaS 가격 체계</span></div>
  <div class="section-desc">
    과금 단위: 계약 농가 1호당 월정액. 계열화사업자가 지불하고, 계약 농가는 무료로 사용.
    농가 입장의 도입 장벽을 0으로 만들어 자연스러운 바이럴 확산을 유도한다.
  </div>

  <table>
    <thead>
      <tr>
        <th>플랜</th>
        <th>계약 농가 수</th>
        <th>단가 (호/월)</th>
        <th>월 비용 예시</th>
        <th>포함 기능</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>스타터</strong></td>
        <td>100호 이하</td>
        <td><strong>15,000원</strong></td>
        <td>최대 150만원/월</td>
        <td>RAG 질의응답 + 방역 기록 + 기본 대시보드</td>
      </tr>
      <tr>
        <td><strong>성장</strong></td>
        <td>100~500호</td>
        <td><strong>12,000원</strong></td>
        <td>120~600만원/월</td>
        <td>위 + 차량 이동 추적 + 질병 발생 알림</td>
      </tr>
      <tr class="table-highlight">
        <td><strong>엔터프라이즈</strong></td>
        <td>500호 이상</td>
        <td><strong>10,000원</strong></td>
        <td>500만원+/월</td>
        <td>위 + 커스텀 리포트 + API 연동 + 전담 CS</td>
      </tr>
    </tbody>
  </table>

  <div class="section-divider">
    <div class="section-divider-text">가격 근거 — 왜 이 가격이 합리적인가</div>
    <div class="section-divider-line"></div>
  </div>

  <div class="stat-row">
    <div class="stat-card">
      <div class="stat-card-num">30~80만원</div>
      <div class="stat-card-label">계열화사업자의<br>농가당 수의 지원비/월 (기존)</div>
    </div>
    <div class="stat-card orange">
      <div class="stat-card-num">1~5%</div>
      <div class="stat-card-label">팜플 비용 =<br>기존 지출 대비 비율</div>
    </div>
    <div class="stat-card blue">
      <div class="stat-card-num">수천만원</div>
      <div class="stat-card-label">AI 발생 시<br>농가당 평균 피해액</div>
    </div>
    <div class="stat-card">
      <div class="stat-card-num">보험료</div>
      <div class="stat-card-label">계열화사업자에게<br>팜플의 포지셔닝</div>
    </div>
  </div>

  <div class="section-divider">
    <div class="section-divider-text">파일럿 가격 정책</div>
    <div class="section-divider-line"></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>구분</th>
        <th>기간</th>
        <th>가격</th>
        <th>조건</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>무료 파일럿</strong></td>
        <td>3개월</td>
        <td>무료</td>
        <td>계약 농가 50호 이상 참여, 월별 사용 데이터 공유</td>
      </tr>
      <tr>
        <td><strong>ROI 검증 후</strong></td>
        <td>파일럿 종료 시</td>
        <td>정가 적용</td>
        <td>파일럿 ROI 리포트 기반 본계약 전환</td>
      </tr>
      <tr class="table-highlight">
        <td><strong>연간 선결제</strong></td>
        <td>12개월</td>
        <td>10% 할인</td>
        <td>현금 흐름 확보 + 고객 락인 강화</td>
      </tr>
    </tbody>
  </table>

  <div class="highlight-box">
    <div class="highlight-box-label">핵심 세일즈 메시지</div>
    <div class="highlight-box-text">
      "AI 한 번 발생하면 그 농가 물량만 손실이 아닙니다. 도계장 라인이 멈추고 다른 계약 농가에도 이동제한이 걸립니다.
      월 1.5만원은 공급망 보험료입니다. 파일럿 3개월 후 ROI가 안 나오면 바로 중단하셔도 됩니다."
    </div>
  </div>

  <div class="footnote">
    <span>팜플 FarmFlow · GTM &amp; Sales Plan 2026</span>
    <span>7 / 10</span>
  </div>
</div>


<!-- ══════════════════════════════════════════
     PAGE 8: 매출 추정
══════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="page-header-left">
      <div class="page-header-dot"></div>
      <div class="page-header-title">06 · 매출 추정 (Year 1~5)</div>
    </div>
    <div class="page-header-logo">팜플 FarmFlow</div>
  </div>

  <div class="section-num">REVENUE PROJECTIONS</div>
  <div class="section-title">5개년 <span>ARR 시나리오</span></div>
  <div class="section-desc">
    계열화사업자 1개 계약 = 수백 계약 농가 접근이라는 레버리지 구조. 계약사 수가 늘수록 ARR은 비선형으로 증가한다.
  </div>

  <!-- Bar chart -->
  <div style="margin-bottom: 20px;">
    <div class="revenue-row">
      <div class="revenue-label">Year 1</div>
      <div class="revenue-bar-bg">
        <div class="revenue-bar" style="width: 6%;">6천만</div>
      </div>
      <div class="revenue-amt">8,640만원</div>
    </div>
    <div class="revenue-row">
      <div class="revenue-label">Year 2</div>
      <div class="revenue-bar-bg">
        <div class="revenue-bar" style="width: 20%;">1.8억</div>
      </div>
      <div class="revenue-amt">3.3억원</div>
    </div>
    <div class="revenue-row">
      <div class="revenue-label">Year 3</div>
      <div class="revenue-bar-bg">
        <div class="revenue-bar" style="width: 42%;">4.2억</div>
      </div>
      <div class="revenue-amt">10.1억원</div>
    </div>
    <div class="revenue-row">
      <div class="revenue-label">Year 4</div>
      <div class="revenue-bar-bg">
        <div class="revenue-bar" style="width: 65%;">16억</div>
      </div>
      <div class="revenue-amt">16.0억원</div>
    </div>
    <div class="revenue-row">
      <div class="revenue-label">Year 5</div>
      <div class="revenue-bar-bg">
        <div class="revenue-bar" style="width: 100%;">24억 (목표)</div>
      </div>
      <div class="revenue-amt">24.0억원</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>연도</th>
        <th>계약 계열사</th>
        <th>계약 농가 수</th>
        <th>평균 단가 (호/월)</th>
        <th>ARR</th>
        <th>비고</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Year 1</strong></td>
        <td>2개사</td>
        <td>600호</td>
        <td>12,000원</td>
        <td><strong>8,640만원</strong></td>
        <td>파일럿 전환 2개사 (중형)</td>
      </tr>
      <tr>
        <td><strong>Year 2</strong></td>
        <td>5개사</td>
        <td>2,500호</td>
        <td>11,000원</td>
        <td><strong>3.3억원</strong></td>
        <td>대형 1 + 중형 4 (레퍼런스 확장)</td>
      </tr>
      <tr>
        <td><strong>Year 3</strong></td>
        <td>12개사</td>
        <td>8,000호</td>
        <td>10,500원</td>
        <td><strong>10.1억원</strong></td>
        <td>닭·오리·돼지 계열사 통합</td>
      </tr>
      <tr>
        <td><strong>Year 4</strong></td>
        <td>18개사</td>
        <td>14,000호</td>
        <td>10,000원</td>
        <td><strong>16.8억원</strong></td>
        <td>대형사 하림·선진 진입</td>
      </tr>
      <tr class="table-highlight">
        <td><strong>Year 5</strong></td>
        <td>25개사</td>
        <td>20,000호</td>
        <td>10,000원</td>
        <td><strong>24.0억원</strong></td>
        <td>수출 농가·오리·돼지 풀 커버</td>
      </tr>
    </tbody>
  </table>

  <div class="section-divider">
    <div class="section-divider-text">추가 매출 업셀 기회</div>
    <div class="section-divider-line"></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>업셀 항목</th>
        <th>대상</th>
        <th>추가 단가</th>
        <th>ARR 기여 (Year 3 기준)</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>CCTV 방역 행위 인식 모듈</td>
        <td>대형 계열사</td>
        <td>+5,000원/호/월</td>
        <td>+2.4억원</td>
      </tr>
      <tr>
        <td>커스텀 분기 리포트 (감사 대응)</td>
        <td>HACCP 인증사</td>
        <td>연 500만원/사</td>
        <td>+6,000만원</td>
      </tr>
      <tr>
        <td>보험사 데이터 제휴</td>
        <td>농업 손해보험사</td>
        <td>데이터 수수료</td>
        <td>TBD</td>
      </tr>
    </tbody>
  </table>

  <div class="footnote">
    <span>팜플 FarmFlow · GTM &amp; Sales Plan 2026</span>
    <span>8 / 10</span>
  </div>
</div>


<!-- ══════════════════════════════════════════
     PAGE 9: 세일즈 플레이북
══════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="page-header-left">
      <div class="page-header-dot"></div>
      <div class="page-header-title">07 · 세일즈 플레이북</div>
    </div>
    <div class="page-header-logo">팜플 FarmFlow</div>
  </div>

  <div class="section-num">SALES PLAYBOOK</div>
  <div class="section-title">3단계 <span>세일즈 실행 전략</span></div>

  <div class="phase-block">
    <div class="phase-header">
      <div class="phase-num">Phase 1</div>
      <div class="phase-title">거점 확보 — 첫 파일럿 계약 2개사</div>
      <div class="phase-period">0~6개월</div>
    </div>
    <div class="phase-body">
      <ul>
        <li><strong>타깃:</strong> 중형 계열화사업자 (계약 농가 100~400호) — 마니커, 참프레, 올품, 이지바이오</li>
        <li><strong>진입 전략:</strong> 계열사 전속 수의사(담당수의사) 먼저 접촉 → 내부 챔피언으로 육성 → 구매팀·경영진 미팅</li>
        <li><strong>첫 번째 콜 질문:</strong> "AI 발생 시 계약 농가 방역 기록이 보상금 감액에 직접 영향합니다. 현재 어떻게 관리하고 계세요?"</li>
        <li><strong>공공 레버리지:</strong> 농림축산검역본부 스마트방역 파일럿 사업 공모 지원 → 공공 레퍼런스 확보</li>
        <li><strong>파일럿 조건:</strong> 3개월 무료, 계약 농가 50호 이상 참여, 월별 사용 데이터 공유 의무</li>
      </ul>
    </div>
  </div>

  <div class="phase-block phase2">
    <div class="phase-header">
      <div class="phase-num">Phase 2</div>
      <div class="phase-title">레퍼런스 확장 — 5개사, 2,500 계약 농가</div>
      <div class="phase-period">6~18개월</div>
    </div>
    <div class="phase-body">
      <ul>
        <li><strong>핵심 자산:</strong> Phase 1 파일럿 결과 ROI 리포트 (방역 이상 사전 탐지 건수, 기록 누락률 감소 %, 보상금 감액 방지 금액)</li>
        <li><strong>채널 확장:</strong> 대한양계협회·대한한돈협회 세미나 부스 참가, 농협사료·하나로유통 채널 파트너십</li>
        <li><strong>보도자료:</strong> "○○계열사, AI 방역 이력 100% 디지털화로 보상금 감액 제로 달성"</li>
        <li><strong>대형사 진입 준비:</strong> 하림·선진 IT 구매팀 접촉, ERP 연동 가능성 타진</li>
      </ul>
    </div>
  </div>

  <div class="phase-block phase3">
    <div class="phase-header">
      <div class="phase-num">Phase 3</div>
      <div class="phase-title">락인 심화 — ERP 연동 + 생태계 확장</div>
      <div class="phase-period">18개월+</div>
    </div>
    <div class="phase-body">
      <ul>
        <li><strong>ERP 연동:</strong> 계열사 내부 농가 관리 시스템 API 연동 → 팜플 전환 비용 극대화 (락인)</li>
        <li><strong>보험사 연계:</strong> 농업 손해보험 언더라이터에게 방역 등급 데이터 제공 → 우수 농가 보험료 할인 → 계열사에 추가 가치</li>
        <li><strong>수출 농가 확장:</strong> HACCP·SQF 감사 대응 리포트로 수출 계약 농가 공략</li>
        <li><strong>정부 연계:</strong> 방역본부 데이터 플랫폼과 API 연동 → 정부 조달 가능성 타진</li>
      </ul>
    </div>
  </div>

  <div class="section-divider">
    <div class="section-divider-text">세일즈 프로세스 (단계별 플로우)</div>
    <div class="section-divider-line"></div>
  </div>

  <div class="process-flow">
    <div class="process-step">① 수의사<br>첫 접촉</div>
    <div class="process-arrow">→</div>
    <div class="process-step">② 경영진<br>데모</div>
    <div class="process-arrow">→</div>
    <div class="process-step">③ 파일럿<br>계약</div>
    <div class="process-arrow">→</div>
    <div class="process-step">④ 3개월<br>운영</div>
    <div class="process-arrow">→</div>
    <div class="process-step">⑤ ROI<br>리포트</div>
    <div class="process-arrow">→</div>
    <div class="process-step">⑥ 본계약<br>전환</div>
    <div class="process-arrow">→</div>
    <div class="process-step">⑦ 농가<br>온보딩</div>
    <div class="process-arrow">→</div>
    <div class="process-step">⑧ 분기<br>리뷰·업셀</div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-value">60%+</div>
      <div class="kpi-label">파일럿 →<br>본계약 전환율 목표</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-value">70%+</div>
      <div class="kpi-label">농가 활성 사용률<br>(주 1회+ 접속)</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-value">90%+</div>
      <div class="kpi-label">연간 계약<br>갱신율 목표</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-value">3~6개월</div>
      <div class="kpi-label">세일즈 사이클<br>(첫 접촉 → 본계약)</div>
    </div>
  </div>

  <div class="footnote">
    <span>팜플 FarmFlow · GTM &amp; Sales Plan 2026</span>
    <span>9 / 10</span>
  </div>
</div>


<!-- ══════════════════════════════════════════
     PAGE 10: 우선 타깃 & 실행 로드맵
══════════════════════════════════════════ -->
<div class="page">
  <div class="page-header">
    <div class="page-header-left">
      <div class="page-header-dot"></div>
      <div class="page-header-title">08 · 우선 타깃 &amp; 실행 로드맵</div>
    </div>
    <div class="page-header-logo">팜플 FarmFlow</div>
  </div>

  <div class="section-num">PRIORITY TARGETS & EXECUTION ROADMAP</div>
  <div class="section-title">지금 바로 <span>연락할 1순위 타깃</span></div>
  <div class="section-desc">
    최대형(하림·CJ)은 인하우스 개발 여력이 있어 세일즈 사이클이 길다. 중형 계열사가 빠른 의사결정과 높은 방역 디지털화 필요성을 동시에 갖춘 최적 초기 타깃이다.
  </div>

  <div class="target-card">
    <div class="target-rank">1</div>
    <div>
      <div class="target-name">마니커 <span class="badge badge-green">★ 최우선</span></div>
      <div class="target-reason">하림·CJ 대비 중형사로 의사결정 빠름. 오리 계열화도 운영 → 축종 다양화로 AI 리스크 민감도 높음. 방역 디지털화 시스템 미비 가능성 높은 구조.</div>
    </div>
  </div>

  <div class="target-card">
    <div class="target-rank rank2">2</div>
    <div>
      <div class="target-name">참프레 <span class="badge badge-orange">1순위</span></div>
      <div class="target-reason">친환경·무항생제 브랜드 이미지 강점 → 방역 기록 문서화가 마케팅 자산이 됨. HACCP·ESG 보고서에 팜플 데이터 활용 가능하다는 각도로 접근.</div>
    </div>
  </div>

  <div class="target-card">
    <div class="target-rank rank3">3</div>
    <div>
      <div class="target-name">이지바이오 <span class="badge badge-blue">1순위</span></div>
      <div class="target-reason">양돈 계열화 중형사. 스마트팜 관심도 높고 방역 전산화 니즈 존재. 돼지 FMD 리스크가 크기 때문에 보상금 관련 ROI 메시지가 효과적.</div>
    </div>
  </div>

  <div class="target-card">
    <div class="target-rank rank4">4</div>
    <div>
      <div class="target-name">올품 <span class="badge badge-orange">1순위</span></div>
      <div class="target-reason">중형 육계 계열사. 하림 계열 분리 후 독자 경쟁력 강화 중 → 외부 솔루션 도입 의향 높을 가능성. 방역 경쟁력이 브랜드 차별화로 연결됨을 어필.</div>
    </div>
  </div>

  <div class="section-divider">
    <div class="section-divider-text">분기별 실행 타임라인</div>
    <div class="section-divider-line"></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>기간</th>
        <th>실행 항목</th>
        <th>목표 결과물</th>
        <th>담당</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>26년 Q2<br>(지금)</strong></td>
        <td>마니커·참프레 수의사 첫 접촉, 데모 자료 완성</td>
        <td>파일럿 미팅 2건</td>
        <td>BD</td>
      </tr>
      <tr>
        <td><strong>26년 Q3</strong></td>
        <td>파일럿 계약 2건, 농가 온보딩 50호+</td>
        <td>파일럿 계약서 2건</td>
        <td>BD + PM</td>
      </tr>
      <tr>
        <td><strong>26년 Q4</strong></td>
        <td>파일럿 ROI 리포트 발행, 본계약 전환</td>
        <td>ARR 3,000만원+</td>
        <td>전팀</td>
      </tr>
      <tr>
        <td><strong>27년 Q1</strong></td>
        <td>양계협회 세미나 부스, 레퍼런스 영업 3건+</td>
        <td>파이프라인 5개사</td>
        <td>BD</td>
      </tr>
      <tr class="table-highlight">
        <td><strong>27년 Q2</strong></td>
        <td>5개사 본계약, 검역본부 스마트방역 공모 지원</td>
        <td>ARR 1.8억원</td>
        <td>전팀</td>
      </tr>
    </tbody>
  </table>

  <div class="highlight-box" style="margin-top: 16px;">
    <div class="highlight-box-label">최종 핵심 메시지</div>
    <div class="highlight-box-text">
      "계약 농가 한 곳이 AI에 걸리면 ○○사의 공급망이 흔들립니다. 팜플은 계약 농가 전체의 방역 이력을 실시간으로 보여주는 계열화사업자용 방역 관제 플랫폼입니다.
      월 1만원대 보험료로, 공급망 리스크를 데이터로 관리하십시오."
    </div>
  </div>

  <div class="footnote">
    <span>팜플 FarmFlow · GTM &amp; Sales Plan 2026</span>
    <span>10 / 10 · Confidential</span>
  </div>
</div>

</body>
</html>`;

(async () => {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    const page = await browser.newPage();

    await page.setContent(html, { waitUntil: 'networkidle0', timeout: 30000 });

    // Wait extra for Google Fonts to load
    await new Promise(resolve => setTimeout(resolve, 2000));

    const outputPath = path.join(__dirname, '..', 'FarmFlow_GTM_Sales_Plan_2026.pdf');

    await page.pdf({
      path: outputPath,
      format: 'A4',
      margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
      printBackground: true,
      preferCSSPageSize: false,
    });

    console.log(`✅ PDF 생성 완료!`);
    console.log(`📄 파일 위치: ${outputPath}`);
  } finally {
    await browser.close();
  }
})();
