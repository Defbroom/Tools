'use strict';

function createComparator() {
  // Myers searches from both ends of a range to find a shortest edit path in linear space.
  function findSplit(left, right, leftStart, leftEnd, rightStart, rightEnd) {
    const leftSize = leftEnd - leftStart;
    const rightSize = rightEnd - rightStart;
    const maxDistance = Math.ceil((leftSize + rightSize) / 2);
    const offset = maxDistance + 1;
    const forward = new Int32Array(2 * maxDistance + 3).fill(-1);
    const backward = new Int32Array(forward.length).fill(-1);
    forward[offset + 1] = backward[offset + 1] = 0;

    const delta = leftSize - rightSize;
    const oddDelta = delta % 2 !== 0;
    let forwardStart = 0;
    let forwardEnd = 0;
    let backwardStart = 0;
    let backwardEnd = 0;

    for (let distance = 0; distance <= maxDistance; distance++) {
      for (let diagonal = -distance + forwardStart; diagonal <= distance - forwardEnd; diagonal += 2) {
        const index = offset + diagonal;
        const advanceRight = diagonal === -distance ||
          (diagonal !== distance && forward[index - 1] < forward[index + 1]);
        let x = advanceRight ? forward[index + 1] : forward[index - 1] + 1;
        let y = x - diagonal;
        while (x < leftSize && y < rightSize && left[leftStart + x] === right[rightStart + y]) {
          x++;
          y++;
        }
        forward[index] = x;

        if (x > leftSize) {
          forwardEnd += 2;
        } else if (y > rightSize) {
          forwardStart += 2;
        } else if (oddDelta && x + backward[offset + delta - diagonal] >= leftSize &&
          backward[offset + delta - diagonal] >= 0) {
          return [leftStart + x, rightStart + y];
        }
      }

      for (let diagonal = -distance + backwardStart; diagonal <= distance - backwardEnd; diagonal += 2) {
        const index = offset + diagonal;
        const advanceRight = diagonal === -distance ||
          (diagonal !== distance && backward[index - 1] < backward[index + 1]);
        let x = advanceRight ? backward[index + 1] : backward[index - 1] + 1;
        let y = x - diagonal;
        while (x < leftSize && y < rightSize && left[leftEnd - x - 1] === right[rightEnd - y - 1]) {
          x++;
          y++;
        }
        backward[index] = x;

        if (x > leftSize) {
          backwardEnd += 2;
        } else if (y > rightSize) {
          backwardStart += 2;
        } else if (!oddDelta) {
          const forwardDiagonal = delta - diagonal;
          const forwardX = forward[offset + forwardDiagonal];
          if (forwardX >= 0 && forwardX + x >= leftSize) {
            return [leftStart + forwardX, rightStart + forwardX - forwardDiagonal];
          }
        }
      }
    }
    return null;
  }

  function findMatches(left, right) {
    const matches = [];
    const pending = [[0, left.length, 0, right.length]];

    while (pending.length) {
      let [leftStart, leftEnd, rightStart, rightEnd] = pending.pop();
      while (leftStart < leftEnd && rightStart < rightEnd && left[leftStart] === right[rightStart]) {
        matches.push([leftStart++, rightStart++]);
      }

      const originalLeftEnd = leftEnd;
      const originalRightEnd = rightEnd;
      while (leftStart < leftEnd && rightStart < rightEnd && left[leftEnd - 1] === right[rightEnd - 1]) {
        leftEnd--;
        rightEnd--;
      }
      if (leftEnd < originalLeftEnd) pending.push([leftEnd, originalLeftEnd, rightEnd, originalRightEnd]);
      if (leftStart === leftEnd || rightStart === rightEnd) continue;

      // Entirely different ranges have no path worth searching for.
      const sharedValues = new Set(left.slice(leftStart, leftEnd));
      let rightMatch = rightStart;
      while (rightMatch < rightEnd && !sharedValues.has(right[rightMatch])) rightMatch++;
      if (rightMatch === rightEnd) continue;

      const split = findSplit(left, right, leftStart, leftEnd, rightStart, rightEnd);
      if (!split) continue;
      const [leftMiddle, rightMiddle] = split;
      if ((leftMiddle === leftStart && rightMiddle === rightStart) ||
          (leftMiddle === leftEnd && rightMiddle === rightEnd)) continue;

      pending.push([leftMiddle, leftEnd, rightMiddle, rightEnd]);
      pending.push([leftStart, leftMiddle, rightStart, rightMiddle]);
    }
    return matches;
  }

  function splitLines(text) {
    // Keep an empty final line so the result shows a missing or added final newline.
    return text === '' ? [] : text.split(/\r\n|\r|\n/);
  }

  function compare(leftText, rightText) {
    const left = splitLines(leftText);
    const right = splitLines(rightText);
    const leftValues = new Set(left);
    const rightValues = new Set(right);
    const leftCandidates = [];
    const rightCandidates = [];
    for (const [index, line] of left.entries()) {
      if (rightValues.has(line)) leftCandidates.push(index);
    }
    for (const [index, line] of right.entries()) {
      if (leftValues.has(line)) rightCandidates.push(index);
    }
    const matches = findMatches(
      leftCandidates.map(index => left[index]),
      rightCandidates.map(index => right[index]),
    );
    const rows = [];
    let leftLine = 0;
    let rightLine = 0;

    function appendChanges(leftEnd, rightEnd) {
      while (leftLine < leftEnd || rightLine < rightEnd) {
        rows.push([leftLine < leftEnd ? leftLine++ : -1, rightLine < rightEnd ? rightLine++ : -1, false]);
      }
    }

    for (const [leftMatch, rightMatch] of matches) {
      appendChanges(leftCandidates[leftMatch], rightCandidates[rightMatch]);
      rows.push([leftLine++, rightLine++, true]);
    }
    appendChanges(left.length, right.length);

    return { left, right, rows, matched: matches.length };
  }

  function highlight(leftLine, rightLine) {
    if (leftLine.length > 320 || rightLine.length > 320) return null;
    const left = Array.from(leftLine);
    const right = Array.from(rightLine);
    const matches = findMatches(left, right);
    if (!matches.length) return null;

    function markSegments(values, side) {
      const same = new Set(matches.map(match => match[side]));
      const parts = [];
      for (const [index, character] of values.entries()) {
        const changed = !same.has(index);
        const last = parts.at(-1);
        if (last && last[1] === changed) last[0] += character;
        else parts.push([character, changed]);
      }
      return parts;
    }

    return [markSegments(left, 0), markSegments(right, 1)];
  }

  return { compare, highlight };
}

const textComparator = createComparator();
if (typeof module !== 'undefined') module.exports = textComparator;
