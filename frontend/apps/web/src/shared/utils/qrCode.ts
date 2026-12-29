/**
 * Small dependency-free QR encoder for student GUID cards.
 *
 * It intentionally targets QR version 3 / error-correction level L: a UUID is
 * 36 ASCII bytes while this symbol holds up to 53 byte-mode bytes. Keeping the
 * implementation fixed to the card payload makes it easier to audit and avoids
 * shipping a large QR dependency to every tenant.
 */

const VERSION = 3;
const SIZE = 17 + VERSION * 4;
const DATA_CODEWORDS = 55;
const ERROR_CODEWORDS = 15;
const QUIET_ZONE = 4;

type Matrix = boolean[][];

function appendBits(target: number[], value: number, length: number): void {
  if (length < 0 || length > 31 || value >>> length !== 0) {
    throw new RangeError("Invalid QR bit value.");
  }
  for (let bit = length - 1; bit >= 0; bit -= 1) {
    target.push(((value >>> bit) & 1) !== 0 ? 1 : 0);
  }
}

function createDataCodewords(value: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(value));
  if (bytes.length > 53) {
    throw new RangeError("Student QR payload is too long for the card symbol.");
  }

  const bits: number[] = [];
  appendBits(bits, 0b0100, 4); // Byte mode.
  appendBits(bits, bytes.length, 8); // Version 1-9 byte count.
  for (const byte of bytes) appendBits(bits, byte, 8);

  const capacity = DATA_CODEWORDS * 8;
  const terminator = Math.min(4, capacity - bits.length);
  appendBits(bits, 0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords: number[] = [];
  for (let index = 0; index < bits.length; index += 8) {
    let valueByte = 0;
    for (let offset = 0; offset < 8; offset += 1) {
      valueByte = (valueByte << 1) | bits[index + offset];
    }
    codewords.push(valueByte);
  }

  for (let padIndex = 0; codewords.length < DATA_CODEWORDS; padIndex += 1) {
    codewords.push(padIndex % 2 === 0 ? 0xec : 0x11);
  }
  return codewords;
}

function multiplyGalois(left: number, right: number): number {
  let result = 0;
  for (let index = 7; index >= 0; index -= 1) {
    result = (result << 1) ^ ((result >>> 7) * 0x11d);
    result ^= ((right >>> index) & 1) * left;
  }
  return result;
}

function createReedSolomonDivisor(degree: number): number[] {
  const result = Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;

  for (let index = 0; index < degree; index += 1) {
    for (let coefficient = 0; coefficient < degree; coefficient += 1) {
      result[coefficient] = multiplyGalois(result[coefficient], root);
      if (coefficient + 1 < degree) result[coefficient] ^= result[coefficient + 1];
    }
    root = multiplyGalois(root, 0x02);
  }
  return result;
}

function createReedSolomonRemainder(data: number[], divisor: number[]): number[] {
  const result = Array<number>(divisor.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ result[0];
    result.copyWithin(0, 1);
    result[result.length - 1] = 0;
    for (let index = 0; index < result.length; index += 1) {
      result[index] ^= multiplyGalois(divisor[index], factor);
    }
  }
  return result;
}

function getCodewordBits(value: string): number[] {
  const data = createDataCodewords(value);
  const error = createReedSolomonRemainder(
    data,
    createReedSolomonDivisor(ERROR_CODEWORDS),
  );
  const bits: number[] = [];
  for (const codeword of [...data, ...error]) appendBits(bits, codeword, 8);
  return bits;
}

function emptyGrid<T>(initial: T): T[][] {
  return Array.from({ length: SIZE }, () => Array<T>(SIZE).fill(initial));
}

function setFunctionModule(
  modules: Matrix,
  functions: Matrix,
  x: number,
  y: number,
  dark: boolean,
): void {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  modules[y][x] = dark;
  functions[y][x] = true;
}

function drawFinderPattern(
  modules: Matrix,
  functions: Matrix,
  centerX: number,
  centerY: number,
): void {
  for (let dy = -4; dy <= 4; dy += 1) {
    for (let dx = -4; dx <= 4; dx += 1) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      setFunctionModule(
        modules,
        functions,
        centerX + dx,
        centerY + dy,
        distance !== 2 && distance !== 4,
      );
    }
  }
}

function drawAlignmentPattern(
  modules: Matrix,
  functions: Matrix,
  centerX: number,
  centerY: number,
): void {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      setFunctionModule(
        modules,
        functions,
        centerX + dx,
        centerY + dy,
        Math.max(Math.abs(dx), Math.abs(dy)) !== 1,
      );
    }
  }
}

function getBit(value: number, bit: number): boolean {
  return ((value >>> bit) & 1) !== 0;
}

function drawFormatBits(
  modules: Matrix,
  functions: Matrix,
  mask: number,
): void {
  // Error-correction level L uses format value 01.
  const data = (1 << 3) | mask;
  let remainder = data;
  for (let index = 0; index < 10; index += 1) {
    remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  }
  const bits = ((data << 10) | remainder) ^ 0x5412;

  for (let index = 0; index <= 5; index += 1) {
    setFunctionModule(modules, functions, 8, index, getBit(bits, index));
  }
  setFunctionModule(modules, functions, 8, 7, getBit(bits, 6));
  setFunctionModule(modules, functions, 8, 8, getBit(bits, 7));
  setFunctionModule(modules, functions, 7, 8, getBit(bits, 8));
  for (let index = 9; index < 15; index += 1) {
    setFunctionModule(modules, functions, 14 - index, 8, getBit(bits, index));
  }

  for (let index = 0; index < 8; index += 1) {
    setFunctionModule(modules, functions, SIZE - 1 - index, 8, getBit(bits, index));
  }
  for (let index = 8; index < 15; index += 1) {
    setFunctionModule(modules, functions, 8, SIZE - 15 + index, getBit(bits, index));
  }
  setFunctionModule(modules, functions, 8, SIZE - 8, true);
}

function drawFunctionPatterns(modules: Matrix, functions: Matrix): void {
  for (let index = 0; index < SIZE; index += 1) {
    setFunctionModule(modules, functions, 6, index, index % 2 === 0);
    setFunctionModule(modules, functions, index, 6, index % 2 === 0);
  }

  drawFinderPattern(modules, functions, 3, 3);
  drawFinderPattern(modules, functions, SIZE - 4, 3);
  drawFinderPattern(modules, functions, 3, SIZE - 4);
  drawAlignmentPattern(modules, functions, 22, 22);

  // A placeholder reserves all format-information cells before data placement.
  drawFormatBits(modules, functions, 0);
}

function drawCodewordBits(modules: Matrix, functions: Matrix, bits: number[]): void {
  let bitIndex = 0;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < SIZE; vertical += 1) {
      const upward = ((right + 1) & 2) === 0;
      const y = upward ? SIZE - 1 - vertical : vertical;
      for (let offset = 0; offset < 2; offset += 1) {
        const x = right - offset;
        if (!functions[y][x] && bitIndex < bits.length) {
          modules[y][x] = bits[bitIndex] !== 0;
          bitIndex += 1;
        }
      }
    }
  }

  if (bitIndex !== bits.length) {
    throw new Error("QR payload did not fit the reserved data modules.");
  }
}

function maskApplies(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5: return (x * y) % 2 + (x * y) % 3 === 0;
    case 6: return ((x * y) % 2 + (x * y) % 3) % 2 === 0;
    case 7: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
    default: throw new RangeError("Invalid QR mask.");
  }
}

function applyMask(modules: Matrix, functions: Matrix, mask: number): void {
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      if (!functions[y][x] && maskApplies(mask, x, y)) modules[y][x] = !modules[y][x];
    }
  }
}

function penaltyScore(modules: Matrix): number {
  let score = 0;

  // Adjacent modules in rows and columns.
  for (let y = 0; y < SIZE; y += 1) {
    let runColor = modules[y][0];
    let runLength = 1;
    for (let x = 1; x < SIZE; x += 1) {
      if (modules[y][x] === runColor) runLength += 1;
      else {
        if (runLength >= 5) score += 3 + (runLength - 5);
        runColor = modules[y][x];
        runLength = 1;
      }
    }
    if (runLength >= 5) score += 3 + (runLength - 5);
  }
  for (let x = 0; x < SIZE; x += 1) {
    let runColor = modules[0][x];
    let runLength = 1;
    for (let y = 1; y < SIZE; y += 1) {
      if (modules[y][x] === runColor) runLength += 1;
      else {
        if (runLength >= 5) score += 3 + (runLength - 5);
        runColor = modules[y][x];
        runLength = 1;
      }
    }
    if (runLength >= 5) score += 3 + (runLength - 5);
  }

  // 2x2 blocks.
  for (let y = 0; y < SIZE - 1; y += 1) {
    for (let x = 0; x < SIZE - 1; x += 1) {
      const value = modules[y][x];
      if (value === modules[y][x + 1] && value === modules[y + 1][x] && value === modules[y + 1][x + 1]) {
        score += 3;
      }
    }
  }

  // Finder-like 1:1:3:1:1 patterns with four light modules on either side.
  const finderPattern = [true, false, true, true, true, false, true];
  const allLight = (values: boolean[]) => values.every((value) => !value);
  const matchesPattern = (values: boolean[]) => values.every((value, index) => value === finderPattern[index]);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x <= SIZE - 7; x += 1) {
      const segment = modules[y].slice(x, x + 7);
      if (!matchesPattern(segment)) continue;
      const before = x >= 4 ? modules[y].slice(x - 4, x) : [];
      const after = x + 11 <= SIZE ? modules[y].slice(x + 7, x + 11) : [];
      if ((before.length === 4 && allLight(before)) || (after.length === 4 && allLight(after))) score += 40;
    }
  }
  for (let x = 0; x < SIZE; x += 1) {
    for (let y = 0; y <= SIZE - 7; y += 1) {
      const segment = Array.from({ length: 7 }, (_, offset) => modules[y + offset][x]);
      if (!matchesPattern(segment)) continue;
      const before = y >= 4 ? Array.from({ length: 4 }, (_, offset) => modules[y - 4 + offset][x]) : [];
      const after = y + 11 <= SIZE ? Array.from({ length: 4 }, (_, offset) => modules[y + 7 + offset][x]) : [];
      if ((before.length === 4 && allLight(before)) || (after.length === 4 && allLight(after))) score += 40;
    }
  }

  const darkCount = modules.reduce(
    (total, row) => total + row.filter(Boolean).length,
    0,
  );
  const totalModules = SIZE * SIZE;
  score += Math.floor(Math.abs(darkCount * 20 - totalModules * 10) / totalModules) * 10;
  return score;
}

function cloneMatrix(matrix: Matrix): Matrix {
  return matrix.map((row) => [...row]);
}

export function createQrMatrix(value: string, forcedMask?: number): Matrix {
  const baseModules = emptyGrid(false);
  const functions = emptyGrid(false);
  drawFunctionPatterns(baseModules, functions);
  drawCodewordBits(baseModules, functions, getCodewordBits(value));

  const masks = forcedMask === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [forcedMask];
  let best: Matrix | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const mask of masks) {
    const candidate = cloneMatrix(baseModules);
    applyMask(candidate, functions, mask);
    drawFormatBits(candidate, functions, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  if (!best) throw new Error("Unable to create QR matrix.");
  return best;
}

export function createQrSvgDataUrl(value: string): string {
  const modules = createQrMatrix(value);
  const totalSize = SIZE + QUIET_ZONE * 2;
  const path: string[] = [];

  for (let y = 0; y < SIZE; y += 1) {
    let x = 0;
    while (x < SIZE) {
      if (!modules[y][x]) {
        x += 1;
        continue;
      }
      const start = x;
      while (x < SIZE && modules[y][x]) x += 1;
      const length = x - start;
      path.push(`M${start + QUIET_ZONE} ${y + QUIET_ZONE}h${length}v1h-${length}z`);
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalSize} ${totalSize}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${totalSize}v${totalSize}H0z"/><path fill="#000" d="${path.join("")}"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}