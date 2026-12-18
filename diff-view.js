'use strict';

const diffColumns = document.querySelector('#diff-columns');
const leftResult = document.querySelector('#left-result');
const rightResult = document.querySelector('#right-result');
const pairsByLine = new WeakMap();
const rowObserver = new ResizeObserver(entries => {
  const pairs = new Set(entries.map(({ target }) => pairsByLine.get(target)));
  alignDiffRows(pairs);
});

function createDiffCell(index, line, style, segments, ranges) {
  const cell = document.createElement('div');
  cell.className = 'diff-cell';
  if (index < 0) {
    cell.classList.add('gap');
    cell.setAttribute('aria-hidden', 'true');
    return cell;
  }
  if (style) cell.classList.add(style);

  const wrapper = document.createElement('div');
  wrapper.className = 'diff-line';

  const number = document.createElement('span');
  number.className = 'line-number';
  number.textContent = index + 1;

  const marker = document.createElement('span');
  marker.className = 'line-marker';
  if (style) {
    marker.textContent = style === 'removed' ? '−' : '+';
    marker.setAttribute('role', 'img');
    marker.setAttribute('aria-label', style === 'removed' ? 'Только слева' : 'Только справа');
  }

  const content = document.createElement('code');
  content.className = 'line-content';
  appendSyntax(content, line, ranges, segments);

  wrapper.append(number, marker, content);
  cell.append(wrapper);
  return cell;
}

function alignDiffRows(pairs) {
  // Measure each side's natural height before resizing the paired containers.
  const heights = Array.from(pairs, pair => {
    const [left, right] = pair.map(cell => cell.firstElementChild?.getBoundingClientRect().height ?? 0);
    return Math.max(left, right) + 'px';
  });
  let index = 0;
  for (const pair of pairs) {
    const height = heights[index++];
    for (const cell of pair) {
      if (cell.style.minHeight !== height) cell.style.minHeight = height;
    }
  }
}

function replaceDiffRows(pairs) {
  rowObserver.disconnect();
  const fragments = [document.createDocumentFragment(), document.createDocumentFragment()];
  for (const pair of pairs) {
    pair.forEach((cell, side) => {
      fragments[side].append(cell);
      const line = cell.firstElementChild;
      if (line) {
        pairsByLine.set(line, pair);
        rowObserver.observe(line);
      }
    });
  }
  leftResult.replaceChildren(fragments[0]);
  rightResult.replaceChildren(fragments[1]);
  alignDiffRows(pairs);
}

function diffColumnFor(node) {
  const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  return element?.closest('.diff-column');
}

function selectedDiffText(range, column) {
  const lines = [];
  for (const code of column.querySelectorAll('.line-content')) {
    const start = range.comparePoint(code, 0);
    const end = range.comparePoint(code, code.childNodes.length);
    if (start > 0) break;
    if (end < 0) continue;

    if (start === 0 && end === 0) {
      lines.push(code.textContent);
      continue;
    }

    const part = document.createRange();
    part.selectNodeContents(code);
    if (start < 0) part.setStart(range.startContainer, range.startOffset);
    if (end > 0) part.setEnd(range.endContainer, range.endOffset);
    lines.push(part.toString());
  }
  return lines.join('\n');
}

document.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  const column = diffColumnFor(event.target);
  if (column) diffColumns.dataset.selectionSide = column.dataset.side;
  else delete diffColumns.dataset.selectionSide;
});

document.addEventListener('copy', event => {
  if (event.target.closest?.('textarea, input, [contenteditable="true"]')) return;
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !event.clipboardData) return;
  const column = diffColumnFor(selection.anchorNode);
  if (!diffColumns.contains(column)) return;

  // Copy source characters and line breaks, skipping diff markers and alignment gaps.
  const text = selectedDiffText(selection.getRangeAt(0), column);
  event.clipboardData.setData('text/plain', text);
  event.preventDefault();
});
