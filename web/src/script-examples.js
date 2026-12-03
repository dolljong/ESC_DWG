/**
 * Ready-made scripts offered by the "예제" dropdown above the script editor.
 *
 * The first entry is what the editor starts with, so it stays the simplest one.
 * Every script here must parse cleanly — script-parser.js is the authority, and
 * the examples double as a smoke test of it. When the grammar changes, re-run
 * these through parseScript() before trusting them.
 *
 * House style, which llm/script-spec.js also teaches the model: name every
 * point in a block near the top, label it with a trailing `#` comment, then draw
 * using only those names. Editing a drawing afterwards — moving a corner, adding
 * a dimension off an existing vertex — then means touching one line, and the LLM
 * has a vocabulary to talk about the geometry with.
 *
 * Keep each script short enough to read in one screen; the point is to show a
 * command in context, not to build a real drawing.
 */

/** @type {{name: string, script: string}[]} */
export const SCRIPT_EXAMPLES = [
  {
    name: '1. 기본 도형',
    script: `# 값을 변수로, 위치를 점으로 먼저 정의하고 이름으로 그립니다.

# ── 치수 ─────────────────────────────
H = 1000       # 높이
B = 2000       # 폭

# ── 점 (이름 = x수식, y수식) ─────────
p1 = 0, 0            # 좌하
p2 = p1.x+B, p1.y    # 우하
p3 = p2.x, p2.y+H    # 우상
p4 = p1.x, p1.y+H    # 좌상
pc = B/2, H/2        # 중심

# ── 도형 (좌표 대신 점 이름을 씁니다) ─
rect p1 p3
line p1 p3
line p2 p4
circle pc H/4

# text <점> [정렬] <높이> "내용"
# 정렬: L,C,R + B,M,T (예: LB, CT, R)
text p1 LT 50 "p1"
text p3 RB 50 "p3"
text pc CM 80 "CENTER"
`,
  },

  {
    name: '2. 텍스트 정렬 9종',
    script: `# 정렬 코드는 좌우(L C R) + 상하(B M T) 조합입니다.
# 점(도넛)이 기준 위치이고, 글자가 그 주위 어디에 놓이는지 보세요.
S = 300      # 격자 간격
H = 60       # 문자 높이
d = 16       # 기준점 표시 크기

# ── 점 — 이름을 정렬 코드와 똑같이 지었습니다 ──
pLT = 0,   2*S       # 왼쪽 위
pCT = S,   2*S       # 가운데 위
pRT = 2*S, 2*S       # 오른쪽 위
pLM = 0,   S         # 왼쪽 중간
pCM = S,   S         # 가운데 중간
pRM = 2*S, S         # 오른쪽 중간
pLB = 0,   0         # 왼쪽 아래
pCB = S,   0         # 가운데 아래
pRB = 2*S, 0         # 오른쪽 아래
pTitle = pCT.x, pCT.y+2*S    # 제목

# 기준점 표시
donut pLT 0 d
donut pCT 0 d
donut pRT 0 d
donut pLM 0 d
donut pCM 0 d
donut pRM 0 d
donut pLB 0 d
donut pCB 0 d
donut pRB 0 d

# 윗줄: T (기준점이 글자 위)
text pLT LT H "LT"
text pCT CT H "CT"
text pRT RT H "RT"

# 가운뎃줄: M (기준점이 글자 중간)
text pLM LM H "LM"
text pCM CM H "CM"
text pRM RM H "RM"

# 아랫줄: B (기준점이 글자 아래)
text pLB LB H "LB"
text pCB CB H "CB"
text pRB RB H "RB"

text pTitle CB 80 "TEXT ALIGNMENT"
`,
  },

  {
    name: '3. 치수선 (hdim/vdim/adim)',
    script: `# 치수선 3종. 문자·화살표 크기는 도면 크기에 맞춰 자동으로 정해집니다.
# 마지막 숫자는 거리가 아니라 "단(段)" — 1단이 도형에 가장 가까운 줄이고
# 부호가 방향입니다. 실제 거리는 DIMSCALE(치수 설정)이 정합니다.
B = 1200
H = 800

# ── 점 ───────────────────────────────
p1 = 0, 0            # 좌하
p2 = B/3, 0          # 하단 1/3 지점
p3 = B, 0            # 우하
p4 = B, H            # 우상
p5 = 0, H            # 좌상
pTitle = B/2, H+150  # 제목

pline p1 p3 p4 p5 p1
line p1 p4

# 수평 — 점을 여러 개 나열하면 이웃끼리 치수가 하나씩 생기고
# sum 을 붙이면 전체 거리가 한 단 바깥에 추가됩니다. 음수는 아래쪽.
hdim p1 p2 p3 -1 sum

# 수직 — 양수는 오른쪽
vdim p3 p4 1

# 실제(경사) 거리 — 치수선이 첫 점 → 끝 점 방향에 나란함
adim p1 p4 1

text pTitle CB 70 "DIMENSIONS"
`,
  },

  {
    name: '4. 원 · 호 · 도넛 · 솔리드',
    script: `# 곡선과 채워진 도형들. 그릴 자리를 점으로 먼저 잡아 둡니다.
R = 200        # 공통 반지름
yn = -350      # 이름표 y 좌표

# ── 중심점 ───────────────────────────
c1 = 0, 0            # 원
c2 = 600, 0          # 호
c3 = 1200, 0         # 도넛

# ── 삼각형 solid 꼭짓점 ──────────────
t1 = 1600, -R        # 좌하
t2 = 2000, -R        # 우하
t3 = 1800, R         # 꼭대기

# ── 사각형 solid 꼭짓점 ──────────────
q1 = 2200, -R        # 좌하
q2 = 2600, -R        # 우하
q3 = 2200, R         # 좌상
q4 = 2600, R         # 우상

# ── 폴리라인 지그재그 ────────────────
w1 = 0, 500
w2 = 400, 800
w3 = 800, 500
w4 = 1200, 800
w5 = 1600, 500

# ── 이름표 위치 ──────────────────────
n1 = c1.x, yn
n2 = c2.x, yn
n3 = c3.x, yn
n4 = t3.x, yn
n5 = 2400, yn

circle c1 R

# arc <중심> <반지름> <시작각> <끝각> — 도(degree), 반시계 방향
arc c2 R 0 180
arc c2 R 225 315

# donut <중심> <내측직경> <외측직경> — 반지름이 아니라 직경
donut c3 200 2*R

# solid — 3점이면 삼각형, 4점이면 사각형
# 4점일 때 네 번째 점은 세 번째 점의 "대각"입니다 (DXF 규칙).
solid t1 t2 t3
solid q1 q2 q3 q4

# 열린 폴리라인
pline w1 w2 w3 w4 w5

text n1 CT 70 "circle"
text n2 CT 70 "arc"
text n3 CT 70 "donut"
text n4 CT 70 "solid 3"
text n5 CT 70 "solid 4"
`,
  },

  {
    name: '5. RC 보 단면',
    script: `# 철근콘크리트 보 단면 400 x 700
b = 400        # 폭
h = 700        # 높이
c = 40         # 피복두께
D = 25         # 주철근 직경

# 주철근 중심 높이
yb = c + D/2         # 하부
yt = h - c - D/2     # 상부

# ── 콘크리트 외형 ────────────────────
p1 = 0, 0            # 좌하
p2 = b, 0            # 우하
p3 = b, h            # 우상
p4 = 0, h            # 좌상

# ── 스터럽 (피복 안쪽) ───────────────
s1 = c, c            # 좌하
s2 = b-c, h-c        # 우상

# ── 하부 주철근 3-D25 ────────────────
r1 = c+D, yb         # 좌
r2 = b/2, yb         # 중
r3 = b-c-D, yb       # 우

# ── 상부 주철근 2-D25 ────────────────
r4 = c+D, yt         # 좌
r5 = b-c-D, yt       # 우

# ── 이름표 위치 ──────────────────────
pTitle = b/2, h+120
pTop = b+320, yt
pBot = b+320, yb

rect p1 p3
rect s1 s2

donut r1 0 D
donut r2 0 D
donut r3 0 D
donut r4 0 D
donut r5 0 D

# 치수 — 마지막 숫자는 도형에서 몇 번째 줄인지(단)
hdim p1 p2 -1
vdim p2 p3 1

text pTitle CB 45 "RC BEAM 400x700"
text pTop LM 35 "상부 2-D25"
text pBot LM 35 "하부 3-D25"
`,
  },

  {
    name: '6. 옹벽 단면 (역T형)',
    script: `# 역T형 캔틸레버 옹벽 단면
H = 5000       # 전체 높이
tf = 600       # 저판 두께
tw1 = 300      # 벽체 상단 두께
tw2 = 550      # 벽체 하단 두께
toe = 1000     # 앞굽 폭
heel = 1950    # 뒷굽 폭
B = toe+tw2+heel   # 저판 전체 폭

# 벽체 전면 경사 2% — 상단이 배면쪽으로 기욺
hw = H-tf          # 벽체 높이
dx = 0.02*hw       # 전면 상단이 배면쪽으로 물러나는 거리

# ── 외곽선 점 — 시계 반대 방향으로 한 바퀴 ──
# 앞굽·뒷굽 상면(a3→a4, a7→a8)이 여기 포함되어 있으므로
# 저판 상면을 가로지르는 선을 따로 그리지 않습니다.
a1 = 0, 0             # 저판 좌하
a2 = B, 0             # 저판 우하
a3 = B, tf            # 뒷굽 끝 상면
a4 = toe+tw2, tf      # 배면 하단
a5 = toe+dx+tw1, H    # 배면 상단
a6 = toe+dx, H        # 전면 상단 (2% 만큼 배면쪽)
a7 = toe, tf          # 전면 하단
a8 = 0, tf            # 앞굽 끝 상면

pline a1 a2 a3 a4 a5 a6 a7 a8 a1

# ── 치수 보조점 ──────────────────────
# 벽체 하단 두께를 저판 아래까지 내림
b1 = toe, 0           # 전면 하단의 x
b2 = toe+tw2, 0       # 배면 하단의 x

# 앞굽끝·전면하단·배면하단·뒷굽끝의 x 를 벽체 상단 높이(H)로
# 올려서, 인출선이 오프셋만큼만 짧게 나오게 합니다.
t1 = 0, H             # 앞굽 끝
t2 = toe, H           # 전면 하단
t3 = toe+tw2, H       # 배면 하단
t4 = B, H             # 뒷굽 끝

# ── 이름표 위치 ──────────────────────
pTitle = B/2, H+2000
pToe = toe/2, tf/2
pHeel = B-800, tf/2

# 아래 1단 — 앞굽폭 · 벽체하단두께 · 뒷굽폭
# sum 이 저판 전체 폭을 2단에 자동으로 더합니다.
hdim a1 b1 b2 a2 -1 sum

# 위 1단 — 앞굽끝 · 전면경사 · 상단폭 · 배면경사 · 뒷굽끝
hdim t1 t2 a6 a5 t3 t4 1

# 오른쪽 1단 — 저판 두께 · 벽체 높이, sum 으로 전체 높이까지
vdim a2 a3 t4 1 sum

text pTitle CB 220 "RETAINING WALL H=5.0m"
text pToe CM 150 "앞굽"
text pHeel CM 150 "뒷굽"
`,
  },

  {
    name: '7. 박스 암거 단면',
    script: `# 1련 박스 암거 (박스 컬버트) 단면
Bi = 3000      # 내공 폭
Hi = 2500      # 내공 높이
t = 350        # 벽체 · 상하판 두께
h = 300        # 헌치 크기

B = Bi+2*t     # 전체 폭
H = Hi+2*t     # 전체 높이

# ── 외측 윤곽 ────────────────────────
o1 = 0, 0            # 좌하
o2 = B, 0            # 우하
o3 = B, H            # 우상
o4 = 0, H            # 좌상

# ── 내공 윤곽 — 네 모서리를 헌치로 자른 팔각형 (반시계) ──
i1 = t+h, t          # 바닥 좌
i2 = Bi+t-h, t       # 바닥 우
i3 = Bi+t, t+h       # 우벽 하
i4 = Bi+t, Hi+t-h    # 우벽 상
i5 = Bi+t-h, Hi+t    # 천장 우
i6 = t+h, Hi+t       # 천장 좌
i7 = t, Hi+t-h       # 좌벽 상
i8 = t, t+h          # 좌벽 하

# ── 중심선 ───────────────────────────
cl1 = B/2, -400      # 아래 끝
cl2 = B/2, H+400     # 위 끝

# ── 치수 보조점 ──────────────────────
d1 = t, 0            # 좌측 벽체 안쪽면
d2 = Bi+t, 0         # 우측 벽체 안쪽면
e1 = B, t            # 하부슬래브 상면
e2 = B, Hi+t         # 상부슬래브 하면

# ── 이름표 위치 ──────────────────────
pTitle = B/2, H+700
pIn = t+400, Hi+t-400
pNote = 0, -2500

rect o1 o3
pline i1 i2 i3 i4 i5 i6 i7 i8 i1
ltype center         # 중심선 — 이후 도형은 1점 쇄선
ltscale 0.5          # 짧은 선이라 대시를 절반 크기로
line cl1 cl2
ltype continuous     # 다시 실선
ltscale 1

# 수평 — 벽체두께 · 내공폭 · 벽체두께, sum 으로 전체 폭까지
hdim o1 d1 d2 o2 -1 sum

# 수직 — 하부슬래브 · 내공높이 · 상부슬래브, sum 으로 전체 높이까지
vdim o2 e1 e2 o3 1 sum

text pTitle CB 200 "BOX CULVERT 3.0 x 2.5"
text pIn LT 180 "내공"
text pNote LT 180 "헌치 300x300"
`,
  },

  {
    name: '8. 원형 볼트 배치 (삼각함수)',
    script: `# 플랜지 볼트 구멍을 삼각함수로 배치합니다.
# 반복문이 없으므로 구멍 하나에 한 줄씩 점을 정의합니다.
OD = 600       # 플랜지 외경
BCD = 460      # 볼트 중심원 지름
hd = 26        # 볼트 구멍 지름
R = BCD/2

# ── 점 — 각도는 라디안이므로 radians()로 도를 변환합니다 ──
pc = 0, 0                                    # 플랜지 중심
h1 = R*cos(radians(0)),   R*sin(radians(0))    # 0도
h2 = R*cos(radians(60)),  R*sin(radians(60))   # 60도
h3 = R*cos(radians(120)), R*sin(radians(120))  # 120도
h4 = R*cos(radians(180)), R*sin(radians(180))  # 180도
h5 = R*cos(radians(240)), R*sin(radians(240))  # 240도
h6 = R*cos(radians(300)), R*sin(radians(300))  # 300도

# 중심 표시 십자
m1 = -40, 0
m2 = 40, 0
m3 = 0, -40
m4 = 0, 40

# 치수 · 이름표
# 치수선 위치는 단(段)이라 도면 크기를 따라갑니다. 원을 확실히 비켜 가도록
# 보조점을 원 아래(외경 접선 높이)에 두고 거기서 1단을 내립니다.
w1 = -OD/2, -OD/2    # 외경 좌
w2 = OD/2, -OD/2     # 외경 우
pTitle = 0, OD/2+90

circle pc OD/2
circle pc R

circle h1 hd/2
circle h2 hd/2
circle h3 hd/2
circle h4 hd/2
circle h5 hd/2
circle h6 hd/2

line m1 m2
line m3 m4

hdim w1 w2 -1
text pTitle CB 45 "FLANGE 6-M24 (B.C.D 460)"
`,
  },

  {
    name: '9. 교각 일반도 (평면·정면·측면·기초)',
    script: `# 교각 일반도 — 평면도 · 정면도 · 측면도 · 기초평면도 (S=1:100)
# 원형 기둥 + 곡선 하면 코핑 + 말뚝기초(RCD 4본)
# 원점은 정면도 코핑 상단 좌측 끝입니다. 아래 제원만 바꾸면 네 그림이 함께 바뀝니다.
# 중심선은 ltype center, 평면도의 숨은선(코핑 하면 곡선 시작점)은 ltype hidden 으로 그립니다.
# 그림 네 장이 한 도면에 있어 자동 배율로는 치수 글자가 너무 큽니다.
# [치수 설정]에서 도면 배율(DIMSCALE)을 100 으로 지정하세요 — 원본과 같은 크기가 됩니다.
# 말뚝 인출선 문자("D=2000 L=8800")와 "R=10000"은 고정 문자라 제원을 바꾸면 함께 고쳐야 합니다.

# ── 코핑 ─────────────────────────────
Bc = 14700     # 코핑 길이 (교축직각)
Wc = 2900      # 코핑 폭 (교축방향)
h1 = 1500      # 코핑 끝단 높이
h2 = 2000      # 곡선 하면 높이
Rc = 10000     # 코핑 하면 곡률반지름
s = 250        # 기둥면 ~ 곡선 시작점 (코핑 하면 평탄부)

# ── 기둥 ─────────────────────────────
D = 3400       # 원형 기둥 지름
Hc = 9900      # 코핑 하면 ~ 기초 상면

# ── 기초 · 말뚝 ──────────────────────
Bf = 10000     # 기초 폭 (정사각형)
Hf = 2000      # 기초 두께
lev = 100      # 버림콘크리트 두께 · 확폭
Dp = 2000      # 말뚝 지름
Lp = 8800      # 말뚝 길이
Sp = 6000      # 말뚝 중심 간격
emb = 100      # 말뚝 머리 근입 깊이

# ── 배치 (그림 사이 간격) ────────────
yP = 8500      # 평면도 코핑 하단 y
xS = 33800     # 측면도 중심 x
xF = 55700     # 기초평면도 중심 x
yF = -11400    # 기초평면도 중심 y

# ── 파생 값 ──────────────────────────
R = D/2
xc = Bc/2                       # 기둥 중심 x
xa = xc-R-s                     # 곡선 하단 끝 x
xi = xc-sqrt(R**2-(Wc/2)**2)    # 기둥면과 코핑 전면이 만나는 x
yb1 = -h1                       # 코핑 끝단 하면
yb2 = -(h1+h2)                  # 코핑 하면 (기둥 상단)
ycb = yb2-Hc                    # 기초 상면
yfb = ycb-Hf                    # 기초 하면
ypt = yfb+emb                   # 말뚝 머리
ypb = ypt-Lp                    # 말뚝 끝
px1 = xc-Sp/2                   # 말뚝 1 중심 x
px2 = xc+Sp/2                   # 말뚝 2 중심 x

# 코핑 곡선 — (0,yb1)~(xa,yb2) 를 지나는 반지름 Rc 원호의 중심
cL = hypot(xa, h2)              # 현 길이
dd = sqrt(Rc**2-(cL/2)**2)      # 현 중점 ~ 중심 거리
kL = xa/2-dd*h2/cL, (yb1+yb2)/2-dd*xa/cL    # 왼쪽 곡선 중심
kR = Bc-kL.x, kL.y                          # 오른쪽 곡선 중심
aS = degrees(atan2(yb2-kL.y, xa-kL.x))      # 왼쪽 곡선 시작각
aE = degrees(atan2(yb1-kL.y, -kL.x))        # 왼쪽 곡선 끝각
am = radians((aS+aE)/2)                     # 반지름 인출선 각도

# ═════ 정면도 ═════════════════════════
f1 = 0, 0              # 코핑 상단 좌
f2 = Bc, 0             # 코핑 상단 우
f3 = Bc, yb1           # 코핑 끝단 하면 우
f4 = 0, yb1            # 코핑 끝단 하면 좌
a1 = xa, yb2           # 곡선 하단 좌
a2 = Bc-xa, yb2        # 곡선 하단 우
i1 = xi, yb2           # 기둥·코핑 교선 좌 (하)
i2 = Bc-xi, yb2        # 기둥·코핑 교선 우 (하)
i3 = xi, 0             # 기둥·코핑 교선 좌 (상)
i4 = Bc-xi, 0          # 기둥·코핑 교선 우 (상)
c1 = xc-R, yb2         # 기둥 좌 상단
c2 = xc+R, yb2         # 기둥 우 상단
c3 = xc-R, ycb         # 기둥 좌 하단
c4 = xc+R, ycb         # 기둥 우 하단
g1 = xc-Bf/2, yfb      # 기초 좌하
g2 = xc+Bf/2, ycb      # 기초 우상
g3 = xc+Bf/2, yfb      # 기초 우하
v1 = g1.x-lev, yfb             # 버림 좌상
v2 = g1.x-lev, yfb-lev         # 버림 좌하
v3 = g3.x+lev, yfb-lev         # 버림 우하
v4 = g3.x+lev, yfb             # 버림 우상
m1 = px1-Dp/2, ypt     # 말뚝 1 좌상
m2 = px1+Dp/2, ypb     # 말뚝 1 우하
m3 = px2-Dp/2, ypt     # 말뚝 2 좌상
m4 = px2+Dp/2, ypb     # 말뚝 2 우하
cl1 = xc, 0            # 기둥 중심선 상
cl2 = xc, ycb          # 기둥 중심선 하
cl3 = px1, ypt         # 말뚝 1 중심선 상
cl4 = px1, ypb
cl5 = px2, ypt         # 말뚝 2 중심선 상
cl6 = px2, ypb

pline f4 f1 f2 f3
arc kL Rc aS aE
arc kR Rc 180-aE 180-aS
line a1 i1
line a2 i2
line i3 i1
line i4 i2
line c1 c3
line c2 c4
rect g1 g2
pline g1 v1 v2 v3 v4 g3
rect m1 m2
rect m3 m4
ltype center
line cl1 cl2
line cl3 cl4
line cl5 cl6
ltype continuous

# 곡률반지름 인출선 — 원호 중간점에서 중심 쪽으로
q1 = kL.x+Rc*cos(am), kL.y+Rc*sin(am)               # 원호 위
q2 = kL.x+(Rc-2400)*cos(am), kL.y+(Rc-2400)*sin(am) # 인출선 끝
q3 = q2.x, q2.y+290                                 # 문자
line q1 q2
text q3 LB 250 "R=10000"

# 말뚝 인출선
yL = ypt-5100          # 인출선 높이
e1 = m1.x-5400, yL     # 인출선 왼쪽 끝
e2 = m3.x, yL          # 화살 끝 (말뚝 2 좌측면)
e3 = m1.x, yL          # 화살 끝 (말뚝 1 좌측면)
e4 = e1.x+250, yL+85   # 문자 1
e5 = e1.x+250, yL-85   # 문자 2
line e1 e2
solid e2 (e2.x-250, yL) (e2.x-250, yL+65)
solid e3 (e3.x-250, yL) (e3.x-250, yL+65)
text e4 LB 250 "RCD PILE"
text e5 LT 250 "D=2000 L=8800"

# 정면도 치수
d1 = xc-R, 0           # 기둥면 좌 (상단 치수용)
d2 = xc+R, 0           # 기둥면 우
d3 = xa, 0             # 곡선 끝 좌
d4 = Bc-xa, 0          # 곡선 끝 우
d5 = 0, yb2            # 코핑 하면 (좌측 치수용)
d6 = 0, ycb            # 기초 상면
d7 = 0, yfb            # 기초 하면
d8 = px1, yfb          # 말뚝 1 중심 (하단 치수용)
d9 = px2, yfb          # 말뚝 2 중심
hdim f1 d3 d1 i3 i4 d2 d4 f2 1 sum
vdim f1 f4 d5 d6 d7 -1 sum
hdim v1 g1 d8 d9 g3 v4 -1
hdim g1 g3 -2

# ═════ 평면도 ═════════════════════════
yc = yP+Wc/2           # 평면 중심 y
n1 = 0, yP             # 코핑 좌하
n2 = Bc, yP            # 코핑 우하
n3 = Bc, yP+Wc         # 코핑 우상
n4 = 0, yP+Wc          # 코핑 좌상
n5 = xi, yP            # 기둥에 가려지는 끝 (좌하)
n6 = xi, yP+Wc         # (좌상)
n7 = Bc-xi, yP         # (우하)
n8 = Bc-xi, yP+Wc      # (우상)
nc = xc, yc            # 기둥 중심
pline n6 n4 n1 n5
pline n7 n2 n3 n8
circle nc R

# 숨은선 — 코핑 하면 곡선이 끝나는 위치
h1p = xa, yP           # 좌 (하)
h2p = xa, yP+Wc        # 좌 (상)
h3p = Bc-xa, yP        # 우 (하)
h4p = Bc-xa, yP+Wc     # 우 (상)
ltype hidden
line h1p h2p
line h3p h4p
ltype continuous

u1 = xa, n4.y          # 상단 치수용
u2 = xc-R, n4.y
u3 = xc+R, n4.y
u4 = Bc-xa, n4.y
u5 = 0, yc-R           # 기둥 하단 (좌측 치수용)
u6 = 0, yc+R           # 기둥 상단
hdim n4 u1 u2 n6 n8 u3 u4 n3 1 sum
vdim u5 n1 n4 u6 -1

# ═════ 측면도 ═════════════════════════
s1 = xS-R, 0           # 기둥 좌 상단
s2 = xS+R, 0           # 기둥 우 상단
s3 = xS-R, ycb         # 기둥 좌 하단
s4 = xS+R, ycb         # 기둥 우 하단
s5 = xS-Wc/2, 0        # 코핑 좌 상단
s6 = xS+Wc/2, 0        # 코핑 우 상단
s7 = xS-Wc/2, yb2      # 코핑 좌 하단
s8 = xS+Wc/2, yb2      # 코핑 우 하단
s9 = xS-Wc/2, yb1      # 코핑 끝단선 좌
s10 = xS+Wc/2, yb1     # 코핑 끝단선 우
w1 = xS-Bf/2, yfb      # 기초 좌하
w2 = xS+Bf/2, ycb      # 기초 우상
w3 = xS+Bf/2, yfb      # 기초 우하
w4 = w1.x-lev, yfb
w5 = w1.x-lev, yfb-lev
w6 = w3.x+lev, yfb-lev
w7 = w3.x+lev, yfb
r1 = xS-Sp/2-Dp/2, ypt  # 말뚝 1 좌상
r2 = xS-Sp/2+Dp/2, ypb  # 말뚝 1 우하
r3 = xS+Sp/2-Dp/2, ypt  # 말뚝 2 좌상
r4 = xS+Sp/2+Dp/2, ypb  # 말뚝 2 우하
sc1 = xS, 0             # 기둥 중심선
sc2 = xS, ycb
sc3 = xS-Sp/2, ypt      # 말뚝 중심선
sc4 = xS-Sp/2, ypb
sc5 = xS+Sp/2, ypt
sc6 = xS+Sp/2, ypb

line s1 s2
line s1 s3
line s2 s4
line s5 s7 s8 s6
line s9 s10
rect w1 w2
pline w1 w4 w5 w6 w7 w3
rect r1 r2
rect r3 r4
ltype center
line sc1 sc2
line sc3 sc4
line sc5 sc6
ltype continuous

# 말뚝 인출선
yL2 = yL
k1 = r1.x-5400, yL2    # 인출선 왼쪽 끝
k2 = r3.x, yL2
k3 = r1.x, yL2
k4 = k1.x+250, yL2+85
k5 = k1.x+250, yL2-85
line k1 k2
solid k2 (k2.x-250, yL2) (k2.x-250, yL2+65)
solid k3 (k3.x-250, yL2) (k3.x-250, yL2+65)
text k4 LB 250 "RCD PILE"
text k5 LT 250 "D=2000 L=8800"

# 측면도 치수
t1 = w1.x, 0           # 좌측 치수 기준선 (기초 좌측면)
t2 = w1.x, yb1
t3 = w1.x, yb2
t4 = w1.x, ycb
t5 = w1.x, yfb
t6 = xS-Sp/2, yfb      # 말뚝 1 중심 (하단 치수용)
t7 = xS+Sp/2, yfb      # 말뚝 2 중심
hdim s1 s5 s6 s2 1
vdim t1 t2 t3 t4 t5 -1 sum
hdim w4 w1 t6 t7 w3 w7 -1
hdim w1 w3 -2

# 측면도 위 — 기둥 평면
sp = xS, yc            # 기둥 중심
sp1 = xS-R, yc+R       # 치수용
sp2 = xS+R, yc+R
sp3 = xS, yc+R+1700    # 이름표
circle sp R
hdim sp1 sp2 1
text sp3 CB 700 "기둥"

# ═════ 기초평면도 ═════════════════════
b1 = xF-Bf/2, yF-Bf/2          # 기초 좌하
b2 = xF+Bf/2, yF+Bf/2          # 기초 우상
b3 = b1.x-lev, b1.y-lev        # 버림 좌하
b4 = b2.x+lev, b2.y+lev        # 버림 우상
bc = xF, yF                    # 기둥 중심
o1 = xF-Sp/2, yF+Sp/2          # 말뚝 좌상
o2 = xF+Sp/2, yF+Sp/2          # 말뚝 우상
o3 = xF-Sp/2, yF-Sp/2          # 말뚝 좌하
o4 = xF+Sp/2, yF-Sp/2          # 말뚝 우하
rect b1 b2
rect b3 b4
circle bc R
circle o1 Dp/2
circle o2 Dp/2
circle o3 Dp/2
circle o4 Dp/2

j1 = b3.x, b2.y        # 상단 치수용 (버림 좌)
j2 = b1.x, b2.y        # 기초 좌
j3 = o1.x, b2.y        # 말뚝 좌
j4 = o2.x, b2.y        # 말뚝 우
j5 = b2.x, b2.y        # 기초 우
j6 = b4.x, b2.y        # 버림 우
z1 = b2.x, b4.y        # 우측 치수용 (버림 상)
z2 = b2.x, b2.y        # 기초 상
z3 = b2.x, o2.y        # 말뚝 상
z4 = b2.x, o4.y        # 말뚝 하
z5 = b2.x, b1.y        # 기초 하
z6 = b2.x, b3.y        # 버림 하
hdim j1 j2 j3 j4 j5 j6 1
hdim j2 j5 2
vdim z1 z2 z3 z4 z5 z6 1
vdim z2 z5 2

# ═════ 제목 ═══════════════════════════
T0 = xS, yP+Wc+12500           # 도면 제목
T1 = xS+5200, T0.y-1300        # 축척
T2 = xc, yP+Wc+5600            # 평면도
T3 = xc, 4800                  # 정면도
T4 = xS, 4800                  # 측면도
T5 = xF, yF+Bf/2+3000          # 기초평면도
text T0 CB 1000 "교각일반도"
text T1 LB 700 "S = 1 : 100"
text T2 CB 700 "평면도"
text T3 CB 700 "정면도"
text T4 CB 700 "측면도"
text T5 CB 700 "기초평면도"
`,
  },
];
