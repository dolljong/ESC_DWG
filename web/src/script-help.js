/**
 * Korean script reference shown by the 도움말 button.
 *
 * This is the user-facing twin of ../src/llm/script-spec.js: same grammar, but
 * written for a person rather than a model, and in the language the rest of the
 * UI speaks. It follows the desktop build's manual (desktop/ESC_DWG.py,
 * show_usage) so both versions document the same language.
 *
 * When the grammar in ./script-parser.js changes, update BOTH this file and
 * llm/script-spec.js — otherwise the help and the model drift apart from what
 * the parser actually accepts.
 *
 * Static authored markup; nothing here is built from user input.
 */

/** @type {{title: string, body: string}[]} */
const SECTIONS = [
  {
    title: '기본 규칙',
    body: `
<ul>
  <li>한 줄에 명령 하나. 빈 줄은 무시됩니다.</li>
  <li><code>#</code> 뒤는 주석입니다. 줄 전체 또는 명령 뒤에 붙일 수 있습니다.</li>
  <li>변수와 점은 <b>사용하기 전 줄</b>에 먼저 정의해야 합니다.</li>
  <li>좌표는 단위 없는 숫자이며, 보통 밀리미터 기준으로 씁니다.</li>
</ul>`,
  },
  {
    title: '변수',
    body: `
<p>수식에서 쓸 숫자 값을 지정합니다.</p>
<pre>H = 1000
B = 2000
r = sqrt(H*H + B*B)</pre>`,
  },
  {
    title: '점 (Point)',
    body: `
<p>쉼표로 구분된 두 수식이 점이 됩니다. <code>.x</code> / <code>.y</code> 로 좌표에 접근합니다.</p>
<pre>p1 = 0, 0
p2 = p1.x + B, p1.y
pc = B/2, H/2</pre>
<p>점이 필요한 자리에는 괄호를 쓴 즉석 점도 넣을 수 있습니다 — <code>(0, 0)</code>, <code>(B/2, H*2)</code>.</p>`,
  },
  {
    title: '권장 작성 순서 — 점 먼저',
    body: `
<p>예제들이 모두 이 방식으로 쓰여 있습니다.
   <b>치수 변수 → 점 정의(주석으로 이름표) → 도형 명령</b> 순으로 쓰고,
   도형 명령에는 좌표 대신 <b>점 이름만</b> 넣습니다.</p>
<pre># ── 점 ──────────────────
p1 = 0, 0            <span class="ok"># 좌하</span>
p2 = B, 0            <span class="ok"># 우하</span>
p3 = B, H            <span class="ok"># 우상</span>
p4 = 0, H            <span class="ok"># 좌상</span>
pTitle = B/2, H+150  <span class="ok"># 제목 위치</span>

rect p1 p3           <span class="ok"># 이름으로 그리기</span>
rect (0,0) (B,H)     <span class="bad"># 좌표 직접 — 나중에 지칭할 수 없음</span></pre>
<p class="note">이렇게 해 두면 꼭짓점을 옮길 때 점 정의 한 줄만 고치면 되고,
   치수선·문자를 덧붙일 때도 이미 있는 점을 그대로 쓸 수 있습니다.
   AI에게 <i>"p3 를 오른쪽으로 200 옮겨줘"</i>, <i>"a5 에서 t3 까지 치수 넣어줘"</i>
   처럼 <b>점 이름으로 지시</b>할 수도 있습니다.</p>
<p class="note">문자 위치·치수 보조점에도 이름을 붙이세요(<code>pTitle</code>, <code>pNote</code>,
   <code>d1</code> …). 이름은 ASCII로 짓고, 명령어(<code>line rect text</code> …)나
   함수 이름과 겹치지 않게 합니다.</p>
<p class="note"><b>[점 이름]</b> 버튼을 켜면 정의된 점 위치에 <span class="bad">붉은 점</span>과
   이름이 도면 위에 표시됩니다. 편집하는 대로 바로 갱신되고, 확대·축소해도 크기가 그대로이며,
   저장하는 DXF 파일에는 들어가지 않습니다.</p>`,
  },
  {
    title: '도형 명령어',
    body: `
<dl>
  <dt><code>line &lt;점1&gt; &lt;점2&gt; [&lt;점3&gt; ...]</code></dt>
  <dd>연속된 점 사이를 직선으로 잇습니다.
    <pre>line p1 p2
line (0,0) (100,200) (300,400)</pre></dd>

  <dt><code>circle &lt;중심점&gt; &lt;반지름&gt;</code></dt>
  <dd><pre>circle pc H/4</pre></dd>

  <dt><code>arc &lt;중심점&gt; &lt;반지름&gt; &lt;시작각&gt; &lt;끝각&gt;</code></dt>
  <dd>각도는 도(degree), 반시계 방향입니다.
    <pre>arc pc 200 0 90</pre></dd>

  <dt><code>rect &lt;점1&gt; &lt;점2&gt;</code></dt>
  <dd>두 대각 꼭짓점으로 축에 나란한 사각형을 그립니다.
    <pre>rect p1 p3
rect (0,0) (B,H)</pre></dd>

  <dt><code>polyline &lt;점&gt; &lt;점&gt; ...</code> <span class="alias">(별칭: pline)</span></dt>
  <dd>여러 점을 잇는 열린 폴리라인입니다.
    <pre>pline p1 p2 p3 p4</pre></dd>

  <dt><code>solid &lt;점1&gt; &lt;점2&gt; &lt;점3&gt; [&lt;점4&gt;]</code></dt>
  <dd>채워진 삼각형(3점) 또는 사각형(4점)입니다.
    <p class="note">4점일 때 <b>네 번째 점은 세 번째 점의 대각</b>입니다(DXF 규칙).
      둘레를 따라 순서대로 넣으면 나비 모양이 됩니다.</p>
    <pre>solid p1 p2 p3
solid (0,0) (100,0) (0,100) (100,100)   <span class="ok"># 좌하 우하 좌상 우상</span>
solid (0,0) (100,0) (100,100) (0,100)   <span class="bad"># 둘레 순서 — 나비 모양</span></pre></dd>

  <dt><code>donut &lt;중심점&gt; &lt;내측직경&gt; &lt;외측직경&gt;</code></dt>
  <dd>채워진 링입니다. 반지름이 아니라 <b>직경</b>이며, 외측이 내측보다 커야 합니다.
    <pre>donut pc 100 200</pre></dd>

  <dt><code>text &lt;점&gt; [정렬] &lt;높이&gt; "내용"</code></dt>
  <dd>정렬은 생략 가능하며 기본값은 <code>LB</code>입니다.
    <b>높이는 반드시 있어야 하고</b> 항상 따옴표 내용 바로 앞에 옵니다 — 가장 흔한 실수입니다.
    <p class="note">좌우 <code>L</code>(왼쪽) <code>C</code>(가운데) <code>R</code>(오른쪽) ·
       상하 <code>B</code>(아래) <code>M</code>(중간) <code>T</code>(위)<br>
       조합: LB CB RB LM CM RM LT CT RT</p>
    <pre>text p1 LT 50 "왼쪽 위"
text pc CM 80 "중앙"
text pc 80 "중앙"        <span class="ok"># 정렬 생략 — 가능</span>
text pc CM "중앙"        <span class="bad"># 높이 누락 — 오류</span></pre></dd>
</dl>`,
  },
  {
    title: '선 종류 (점선 · 중심선 · 숨은선)',
    body: `
<p><code>ltype</code> 다음에 그리는 <b>선 · 원 · 호 · 사각형 · 폴리라인</b>이 모두 그 선 종류가 됩니다.
   다른 <code>ltype</code>이 나올 때까지 유지되며, 문자 · 솔리드 · 도넛 · 치수선에는 적용되지 않습니다.</p>
<pre>ltype center         <span class="ok"># 중심선 시작</span>
line cl1 cl2
ltype hidden         <span class="ok"># 숨은선</span>
line h1 h2
ltype continuous     <span class="ok"># 다시 실선</span></pre>
<dl>
  <dt><code>ltype &lt;이름&gt;</code></dt>
  <dd>대소문자 구분 없음.
    <table class="ltype-table">
      <tr><td><code>continuous</code></td><td>실선 (기본값)</td></tr>
      <tr><td><code>dashed</code></td><td>파선 <span class="ok">__ __ __</span></td></tr>
      <tr><td><code>hidden</code></td><td>숨은선 (짧은 파선) <span class="ok">_ _ _ _</span></td></tr>
      <tr><td><code>center</code></td><td>중심선 (1점 쇄선) <span class="ok">____ _ ____</span></td></tr>
      <tr><td><code>phantom</code></td><td>가상선 (2점 쇄선) <span class="ok">____ _ _ ____</span></td></tr>
      <tr><td><code>dashdot</code></td><td>일점쇄선 (점) <span class="ok">__ . __ .</span></td></tr>
      <tr><td><code>dot</code></td><td>점선 <span class="ok">. . . . .</span></td></tr>
    </table></dd>

  <dt><code>ltscale &lt;배율&gt;</code></dt>
  <dd>이후 도형의 대시 크기에 곱하는 배율입니다(기본 1). <code>0.5</code>면 촘촘하게, <code>2</code>면 성기게.</dd>
</dl>
<p class="note">대시 크기는 <b>치수 설정의 도면 배율(DIMSCALE)</b>을 따라갑니다 — 치수 글자와 같은 비율로
   커지고 작아집니다. DXF로 저장하면 CAD 선 종류(LTYPE)와 <code>LTSCALE</code>이 그대로 들어가므로,
   CAD에서 열어도 같은 모양이고 선 종류를 바꿀 수도 있습니다.</p>`,
  },
  {
    title: '치수선',
    body: `
<p>점을 <b>두 개 이상</b> 나열합니다. 이웃한 점끼리 치수가 하나씩 만들어지고,
   치수선은 모두 <b>첫 번째 점</b>이 정한 기준선 위에 나란히 놓입니다 —
   중간 점들의 높이가 제각각이어도 한 줄로 정렬됩니다.</p>
<p>마지막에 <code>sum</code> 을 붙이면 <b>처음~끝 전체 거리</b>가 한 단 바깥에 자동으로 더해집니다.</p>
<pre>hdim a1 b1 b2 a2 -1 sum
<span class="ok"># 1단(아래): a1~b1, b1~b2, b2~a2 세 개
# 2단(아래): a1~a2 전체</span></pre>
<p class="note">마지막 숫자는 거리가 아니라 <b>단(段)</b>입니다. <code>1</code>이 도형에 가장 가까운 줄,
   <code>2</code>가 그 바깥 줄이고, <b>부호가 방향</b>을 정합니다.
   실제 거리는 <code>10 × (1+단) × DIMSCALE</code>이라 문자 높이와 같은 배율을 따르므로,
   도면 크기가 달라져도 치수줄 간격과 글자 크기의 비례가 흐트러지지 않습니다.</p>
<p class="note">문자 높이와 화살표 크기에 인자는 없습니다. 한 도면 안의 치수선은 재는 거리와
   무관하게 <b>모두 같은 크기</b>입니다 — 300짜리 치수와 5000짜리 치수의 글자 크기가 같습니다.</p>
<p class="note"><b>[치수 설정]</b> 버튼에서 색·화살표 모양(화살표/사선 틱/없음)·보조선 옵셋·연장 길이·
   문자 크기와 도면 배율(DIMSCALE)을 바꿀 수 있습니다. 크기 값은 배율을 곱하기 전 값입니다.
   배율은 기본이 <b>자동</b>(도면 크기에 맞춤)이며, 1:100 으로 뽑을 도면이라면 100 처럼 직접
   지정하세요. 설정은 브라우저에 저장되며 화면과 저장하는 DXF에 똑같이 적용됩니다.</p>
<dl>
  <dt><code>hdim &lt;점1&gt; &lt;점2&gt; [&lt;점3&gt; ...] &lt;단&gt; [sum]</code></dt>
  <dd>점들의 <b>수평</b> 거리를 재는 치수선. 단 양수=위, 음수=아래.
    <pre>hdim p1 p2 -1
hdim p1 p2 p3 p4 -1 sum</pre></dd>

  <dt><code>vdim &lt;점1&gt; &lt;점2&gt; [&lt;점3&gt; ...] &lt;단&gt; [sum]</code> <span class="alias">(별칭: ldim)</span></dt>
  <dd>점들의 <b>수직</b> 거리를 재는 치수선. 단 양수=오른쪽, 음수=왼쪽.
    <pre>vdim p2 p3 1
vdim o2 e1 e2 o3 1 sum</pre></dd>

  <dt><code>adim &lt;점1&gt; &lt;점2&gt; [&lt;점3&gt; ...] &lt;단&gt; [sum]</code></dt>
  <dd>점들의 <b>실제</b> 거리를 재며, 치수선이 <b>첫 점 → 끝 점</b> 방향에 나란합니다.
    단은 그 선까지의 수직 방향이고, 첫 점→끝 점 방향의 왼쪽이 양수입니다.
    <pre>adim p1 p3 1</pre></dd>
</dl>`,
  },
  {
    title: '도면에서 끌어서 편집',
    body: `
<p>마우스는 CAD와 같습니다 — <b>왼쪽 버튼은 선택</b>, <b>휠 버튼을 누른 채 끌면 화면 이동</b>, 휠을 굴리면 확대·축소.</p>
<ul>
  <li><b>클릭</b> — 요소 선택, 그 요소를 그린 줄이 스크립트 창에서 선택됩니다. <b>Shift+클릭</b>은 추가·해제, 빈 곳 클릭은 선택 해제.</li>
  <li><b>빈 곳에서 왼쪽 → 오른쪽으로 끌기</b> (파란 실선 박스, 윈도우) — 박스 안에 <b>완전히 들어간</b> 요소만 선택.</li>
  <li><b>오른쪽 → 왼쪽으로 끌기</b> (초록 점선 박스, 크로싱) — 박스에 <b>걸치기만 해도</b> 선택.</li>
  <li><b>선택한 요소를 끌면</b> 선택된 요소 전체를 옮깁니다. 선택하지 않은 요소를 끌면 그 요소만 옮깁니다.</li>
  <li>선택한 요소에 보이는 <b>꼭짓점(네모)을 끌면</b> 그 점만 옮깁니다 — 사각형 모서리, 선 끝, 원 중심, 문자 위치.</li>
  <li>끄는 중 <b>Shift</b>는 가로·세로 고정, <b>Esc</b>는 취소(끄는 중이 아니면 선택 해제).</li>
</ul>
<p>끄는 동안 바뀔 모양이 주황색으로 미리 보이고, 놓으면 <b>점 정의식 끝에 이동량이 더해집니다</b> —
   수식은 그대로 남습니다.</p>
<pre>p3 = p2.x, p2.y+H          <span class="ok"># 끌기 전</span>
p3 = p2.x-195, p2.y+H-160  <span class="ok"># 끈 뒤 — 다시 끌면 같은 숫자에 합쳐짐</span></pre>
<p class="note">다른 점에서 만든 점(<code>p3 = p1.x+B, …</code>)은 기준점이 움직이면 따라오므로 따로 고치지 않습니다.
   그래서 같은 점을 쓰는 다른 도형도 함께 움직입니다. 치수선은 끌 수 없습니다.
   스크립트를 고친 뒤 아직 실행하지 않았다면 먼저 <b>Run Script</b>를 누르세요.
</p>
<p class="note"><b>↶ 실행 취소 / ↷ 다시 실행</b> 버튼이나 <b>Ctrl+Z / Ctrl+Y</b>(Ctrl+Shift+Z)로
   끌기·Run Script·AI 수정·예제 불러오기를 한 단계씩 되돌리고 다시 실행합니다. 화면 위치는 그대로입니다.
   스크립트 창에서 타이핑하고 아직 실행하지 않은 동안에는 Ctrl+Z가 타이핑만 되돌립니다.</p>`,
  },
  {
    title: '수학 함수',
    body: `
<p><code>sin cos tan asin acos atan atan2 sqrt hypot ceil floor abs round min max
int float radians degrees</code> 와 상수 <code>pi</code>.</p>
<p class="note">삼각함수는 <b>라디안</b>을 받습니다. 도 단위는 <code>radians(45)</code>로 변환하세요.</p>`,
  },
  {
    title: '제한 사항',
    body: `
<ul>
  <li>텍스트 내용은 큰따옴표로 감싸며, 내용 안에 큰따옴표를 넣을 수 없고 한 줄이어야 합니다.</li>
  <li>레이어, 색상, 선 굵기는 지원하지 않습니다. 선 종류는 <code>ltype</code> 명령으로만 바꿉니다.</li>
</ul>`,
  },
  {
    title: '전체 예제',
    body: `
<pre># 치수
B = 2000
H = 1000

# 점
p1 = 0, 0            <span class="ok"># 좌하</span>
p2 = B, 0            <span class="ok"># 우하</span>
p3 = B, H            <span class="ok"># 우상</span>
p4 = 0, H            <span class="ok"># 좌상</span>
pc = B/2, H/2        <span class="ok"># 중심</span>

rect p1 p3
line p1 p3
line p2 p4
circle pc H/4
text pc CM 80 "CENTER"

# 치수선 — 마지막 숫자는 도형에서 몇 번째 줄인지(단)
hdim p1 p2 -1
vdim p2 p3 1</pre>`,
  },
];

/** Help content as an HTML string, ready to assign to innerHTML. */
export const SCRIPT_HELP_HTML = SECTIONS.map(
  (s) => `<section><h4>${s.title}</h4>${s.body}</section>`,
).join('\n');
