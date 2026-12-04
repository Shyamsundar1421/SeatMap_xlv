interface QrMatrixProps {
  value: string;
  size?: number;
}

export function QrMatrix({ value, size = 84 }: QrMatrixProps) {
  const grid = 21;
  let seed = 2166136261;
  for (let i = 0; i < value.length; i++) {
    seed ^= value.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }

  const isFinderCell = (r: number, c: number) => {
    const inTopLeft = r < 7 && c < 7;
    const inTopRight = r < 7 && c >= grid - 7;
    const inBottomLeft = r >= grid - 7 && c < 7;
    if (!inTopLeft && !inTopRight && !inBottomLeft) return null;

    const lr = r >= grid - 7 ? r - (grid - 7) : r;
    const lc = c >= grid - 7 ? c - (grid - 7) : c;
    if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
    if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
    return false;
  };

  const cells: { r: number; c: number }[] = [];
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const finder = isFinderCell(r, c);
      if (finder === true) {
        cells.push({ r, c });
      } else if (finder === null) {
        // Reserve quiet separator borders around finders
        const nearTopLeft = r <= 7 && c <= 7;
        const nearTopRight = r <= 7 && c >= grid - 8;
        const nearBottomLeft = r >= grid - 8 && c <= 7;
        if (nearTopLeft || nearTopRight || nearBottomLeft) continue;

        const bit = ((seed >>> ((r * 5 + c) % 24)) ^ (r * 31 + c * 17)) & 1;
        if (bit === 1) {
          cells.push({ r, c });
        }
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${grid} ${grid}`}
      role="img"
      aria-label={`Ticket pass code ${value}`}
      className="bg-white rounded p-1 border border-slate-200 shrink-0"
    >
      {cells.map((cell) => (
        <rect
          key={`${cell.r}-${cell.c}`}
          x={cell.c}
          y={cell.r}
          width={1}
          height={1}
          fill="#0F172A"
        />
      ))}
    </svg>
  );
}
