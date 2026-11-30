/*
 * Soft course-name matching across partner classes (e.g. G1 -> G2).
 * Each class creates its own Firestore course IDs, so when G1 posts a shared announcement or poll
 * tagged with "Graph Theory and Applications, MAT 306", G2 resolves it to G2's matching course ID
 * without reading G1's /courses collection.
 */

const STOPWORDS = new Set([
  'the',
  'and',
  'of',
  'in',
  'to',
  'for',
  'a',
  'an',
  'with',
  'on',
  'at',
  'by',
  'from',
  'intro',
  'introduction',
]);

/** Extracts normalized course codes like "MAT 306", "MCS307", "IT308D", "SSP 101D" -> ["mat306"]. */
export function extractCourseCodes(name: string): string[] {
  const out: string[] = [];
  const re = /\b([a-z]{2,5})\s*[- ]?(\d{3}[a-z]?)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(name)) !== null) {
    out.push(`${m[1].toLowerCase()}${m[2].toLowerCase()}`);
  }
  return [...new Set(out)];
}

function normalize(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function meaningfulTokens(name: string): string[] {
  // Strip course codes first so "MAT 306" does not pollute word overlap when comparing titles.
  const withoutCodes = name.replace(/\b[a-z]{2,5}\s*[- ]?\d{3}[a-z]?\b/gi, ' ');
  return normalize(withoutCodes)
    .split(' ')
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

/** Trailing or standalone numbers (e.g. "Specialization 4" vs "Specialization 5", "Thesis 1" vs "Thesis 2"). */
function standaloneNumbers(name: string): string[] {
  const withoutCodes = name.replace(/\b[a-z]{2,5}\s*[- ]?\d{3}[a-z]?\b/gi, ' ');
  const nums = normalize(withoutCodes)
    .split(' ')
    .filter((t) => /^\d+$/.test(t));
  return [...new Set(nums)];
}

/**
 * Finds the best matching local course id for `sourceCourseName`, or '' if there is no confident match.
 * - Exact normalized name match wins immediately.
 * - Course code match (e.g. MAT 306) wins when unique; conflicting course codes never match.
 * - Soft word overlap (Dice >= 0.6 or subset with >= 2 shared words) matches when unambiguous and
 *   standalone numbers (e.g. 4 vs 5) do not conflict.
 */
export function matchCourseByName(
  sourceCourseName: string | null | undefined,
  localCourses: { id: string; name: string }[],
): string {
  const srcRaw = (sourceCourseName ?? '').trim();
  if (!srcRaw || localCourses.length === 0) return '';

  const srcNorm = normalize(srcRaw);
  if (!srcNorm) return '';

  // 1. Exact normalized match.
  const exact = localCourses.find((c) => normalize(c.name) === srcNorm);
  if (exact) return exact.id;

  // 2. Course code match (e.g. MAT 306, SSP 101D, IT308D).
  const srcCodes = extractCourseCodes(srcRaw);
  if (srcCodes.length > 0) {
    const codeMatches = localCourses.filter((c) => {
      const codes = extractCourseCodes(c.name);
      return codes.some((code) => srcCodes.includes(code));
    });
    if (codeMatches.length === 1) return codeMatches[0].id;
  }

  // 3. Soft word overlap.
  const srcTokens = new Set(meaningfulTokens(srcRaw));
  if (srcTokens.size === 0) return '';
  const srcNums = standaloneNumbers(srcRaw);

  let bestId = '';
  let bestScore = 0;
  let tie = false;

  for (const c of localCourses) {
    const candCodes = extractCourseCodes(c.name);
    // Do not match courses with explicitly different course codes (e.g. IT307D vs IT308D).
    if (srcCodes.length > 0 && candCodes.length > 0 && !candCodes.some((code) => srcCodes.includes(code))) {
      continue;
    }
    const candNums = standaloneNumbers(c.name);
    // Do not match numbered variants when both specify different numbers (e.g. Specialization 4 vs 5).
    if (srcNums.length > 0 && candNums.length > 0 && !candNums.some((n) => srcNums.includes(n))) {
      continue;
    }

    const candTokens = new Set(meaningfulTokens(c.name));
    if (candTokens.size === 0) continue;

    let overlap = 0;
    for (const t of srcTokens) if (candTokens.has(t)) overlap++;
    if (overlap === 0) continue;

    const dice = (2 * overlap) / (srcTokens.size + candTokens.size);
    const minSize = Math.min(srcTokens.size, candTokens.size);
    const subsetMatch = overlap >= 2 && overlap === minSize;
    const score = subsetMatch ? Math.max(dice, 0.75) : dice;

    if (score >= 0.6) {
      if (score > bestScore + 1e-6) {
        bestScore = score;
        bestId = c.id;
        tie = false;
      } else if (Math.abs(score - bestScore) <= 1e-6) {
        tie = true;
      }
    }
  }

  return tie ? '' : bestId;
}
