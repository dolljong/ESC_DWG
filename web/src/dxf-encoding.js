// ─── DXF 문자 인코딩 판별 ───────────────────────────────────────────────────
// DXF 는 R2007(AC1021)부터 UTF-8 이고, 그 전 버전은 $DWGCODEPAGE 가 가리키는
// 코드페이지로 저장된다. 한글 도면은 거의 ANSI_949(CP949)다. dxf-viewer 는
// fileEncoding 옵션을 받을 뿐 스스로 판별하지 않아, 기본값(UTF-8)로 읽으면
// 옛 버전 파일의 한글이 전부 깨진다.
//
// 판별 순서:
//   1) 0x80 이상 바이트가 없으면 어느 인코딩으로 읽어도 같다 → utf-8
//   2) UTF-8 로 오류 없이 풀리면 → utf-8  (CP949 한글이 우연히 유효한 UTF-8 이 될 확률은 무시할 만하다)
//   3) 헤더의 $DWGCODEPAGE 를 TextDecoder 라벨로 바꿔 쓴다
//   4) 없거나 모르는 코드페이지면 → euc-kr  (한글 도면이 대상이므로)

const CODEPAGE_LABELS = {
  '874': 'windows-874',
  '932': 'shift_jis',
  '936': 'gbk',
  '949': 'euc-kr',      // 브라우저의 euc-kr 은 windows-949 확장(UHC)이라 CP949 전체를 읽는다
  '950': 'big5',
  '1250': 'windows-1250',
  '1251': 'windows-1251',
  '1252': 'windows-1252',
  '1253': 'windows-1253',
  '1254': 'windows-1254',
  '1255': 'windows-1255',
  '1256': 'windows-1256',
  '1257': 'windows-1257',
  '1258': 'windows-1258',
  '866': 'ibm866',
};

const FALLBACK = 'euc-kr';

/** 헤더 섹션에서 $ACADVER 와 $DWGCODEPAGE 값을 읽는다. 둘 다 ASCII 라 latin1 로 훑는다. */
export function readDxfHeader(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 65536));
  const version = /\$ACADVER\s*\r?\n\s*1\r?\n\s*(AC\d+)/.exec(head)?.[1] ?? null;
  const codepage = /\$DWGCODEPAGE\s*\r?\n\s*3\r?\n\s*(\S+)/.exec(head)?.[1] ?? null;
  return { version, codepage };
}

function codepageToLabel(codepage) {
  if (!codepage) return null;
  // "ANSI_949", "ansi_949", "949", "DOS437" 같은 꼴이 온다.
  const number = /(\d+)\s*$/.exec(codepage)?.[1];
  const label = number ? CODEPAGE_LABELS[number] : null;
  if (!label) return null;
  try {
    new TextDecoder(label);
    return label;
  } catch {
    return null;
  }
}

function hasHighBytes(bytes) {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] >= 0x80) return true;
  }
  return false;
}

function isValidUtf8(bytes) {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * DXF 파일 바이트를 보고 TextDecoder 라벨을 돌려준다.
 * @param {Uint8Array} bytes
 * @returns {{ encoding: string, version: string|null, codepage: string|null }}
 */
export function detectDxfEncoding(bytes) {
  const { version, codepage } = readDxfHeader(bytes);
  let encoding;
  if (!hasHighBytes(bytes) || isValidUtf8(bytes)) {
    encoding = 'utf-8';
  } else {
    encoding = codepageToLabel(codepage) ?? FALLBACK;
  }
  return { encoding, version, codepage };
}

/**
 * URL(http, blob 모두)의 내용을 통째로 받는다.
 * @param {string} url
 * @param {(received:number, total:number|null)=>void} [progressCbk]
 * @returns {Promise<Uint8Array>}
 */
export async function fetchBytes(url, progressCbk) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`파일을 받지 못했습니다 (HTTP ${response.status})`);
  }
  const total = Number(response.headers.get('Content-Length')) || null;
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    progressCbk?.(received, total);
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
