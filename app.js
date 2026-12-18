'use strict';

const example = {
  left: [
    'export function formatPrice(amount) {',
    '  const locale = "ru-RU";',
    '  const rounded = Math.round(amount);',
    '  const options = {',
    '    style: "currency",',
    '    currency: "RUB",',
    '  };',
    '',
    '  return new Intl.NumberFormat(locale, options).format(rounded);',
    '}',
  ].join('\n'),
  right: [
    'export function formatPrice(amount) {',
    '  const locale = "ru-RU";',
    '  const options = {',
    '    style: "currency",',
    '    currency: "RUB",',
    '    maximumFractionDigits: 2,',
    '  };',
    '',
    '  return new Intl.NumberFormat(locale, options).format(amount);',
    '}',
  ].join('\n'),
};

const leftInput = document.querySelector('#left-input');
const rightInput = document.querySelector('#right-input');
const sourceInputs = document.querySelector('#source-inputs');
const sourceToggle = document.querySelector('#toggle-sources');
const onlyChanges = document.querySelector('#only-changes');
const summary = document.querySelector('#summary');
const emptyState = document.querySelector('#empty-state');
const comparisonPending = document.querySelector('#comparison-pending');
const wrapLines = document.querySelector('#wrap-lines');
const resultScroll = document.querySelector('#result-scroll');
const diffHeader = document.querySelector('#diff-headings');
const workspace = document.querySelector('.workspace');
const sidebarToggle = document.querySelector('#toggle-sidebar');
const fontSizeSelect = document.querySelector('#text-size');
const dividers = workspace.querySelectorAll('.text-divider');
const previousChange = document.querySelector('#previous-change');
const nextChange = document.querySelector('#next-change');
const changePosition = document.querySelector('#change-position');
const licensesDialog = document.querySelector('#licenses-dialog');
const syntaxMode = document.querySelector('#syntax-mode');
const syntaxStatus = document.querySelector('#syntax-status');
const editors = [leftInput, rightInput].map(input => {
  const field = input.parentElement;
  const mirror = field.querySelector('.syntax-mirror');
  return { input, field, mirror, preview: mirror.querySelector('pre') };
});

let lastResult;
let comparedSources;
let comparisonWorker;
let workerUrl;
let changeBlocks = [];
let activeChange = -1;
let activeGrammar;
let syntaxRequest = 0;

function syntaxDocument(editor, text) {
  if (editor.document?.text !== text || editor.document.grammar !== activeGrammar) {
    const lines = text.split('\n');
    editor.document = { text, grammar: activeGrammar, lines, ranges: tokenizeSyntax(lines, activeGrammar) };
  }
  return editor.document;
}

function syncEditorScroll(editor) {
  if (editor.mirror.hidden) return;
  const { input, mirror, preview } = editor;
  mirror.style.width = `${input.clientWidth}px`;
  mirror.style.height = `${input.clientHeight}px`;
  preview.style.transform = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
}

function refreshEditorSyntax(editor) {
  const { input, field, mirror, preview } = editor;
  if (!activeGrammar || !input.value || editor.composing) {
    mirror.hidden = true;
    field.classList.remove('has-syntax');
    if ((!activeGrammar || !input.value) && editor.rendered) {
      preview.replaceChildren();
      editor.rendered = undefined;
      editor.document = undefined;
    }
    return;
  }

  const source = syntaxDocument(editor, input.value);
  if (source !== editor.rendered) {
    const content = document.createDocumentFragment();
    for (const [index, line] of source.lines.entries()) {
      if (index) content.append('\n');
      appendSyntax(content, line, source.ranges[index]);
    }
    preview.replaceChildren(content);
    editor.rendered = source;
  }

  mirror.hidden = false;
  field.classList.add('has-syntax');
  syncEditorScroll(editor);
}

async function changeSyntaxMode() {
  const request = ++syntaxRequest;
  const mode = syntaxMode.value;
  let grammar;
  let status = '';

  if (mode !== 'plain') {
    try {
      grammar = await loadSyntaxGrammar(mode);
      if (!grammar) throw new Error('Missing syntax grammar');
    } catch {
      status = 'Подсветка недоступна. Сравнение текста работает.';
    }
  }

  if (request !== syntaxRequest) return;
  activeGrammar = grammar;
  syntaxStatus.textContent = status;
  syntaxStatus.hidden = !status;
  editors.forEach(refreshEditorSyntax);
  if (lastResult && !comparisonWorker) renderRows({ preserveScroll: true });
}

function renderRows({ preserveScroll = false } = {}) {
  const { left, right, rows } = lastResult;
  const rowPairs = [];
  const filterActive = onlyChanges.checked && !onlyChanges.disabled;
  const scrollTop = resultScroll.scrollTop;
  const [leftRanges, rightRanges] = activeGrammar
    ? [left, right].map((lines, index) => syntaxDocument(editors[index], lines.join('\n')).ranges)
    : [[], []];
  changeBlocks = [];
  let block;

  for (const [leftIndex, rightIndex, equal] of rows) {
    if (equal) block = undefined;
    if (filterActive && equal) continue;
    const segments = !equal && leftIndex >= 0 && rightIndex >= 0
      ? textComparator.highlight(left[leftIndex], right[rightIndex])
      : null;
    const pair = [
      createDiffCell(leftIndex, left[leftIndex], equal ? '' : 'removed', segments?.[0], leftRanges[leftIndex]),
      createDiffCell(rightIndex, right[rightIndex], equal ? '' : 'added', segments?.[1], rightRanges[rightIndex]),
    ];
    if (!equal) {
      if (!block) {
        block = { firstCell: pair[0], cells: [] };
        changeBlocks.push(block);
        for (const cell of pair) {
          if (!cell.classList.contains('gap')) cell.tabIndex = 0;
        }
      }
      for (const cell of pair) cell.dataset.changeBlock = changeBlocks.length - 1;
      block.cells.push(...pair);
    }
    rowPairs.push(pair);
  }

  resultScroll.hidden = rows.length === 0;
  replaceDiffRows(rowPairs);
  updateChangeNavigation();
  if (preserveScroll) resultScroll.scrollTop = scrollTop;
  else if (activeChange < 0) resultScroll.scrollTop = 0;
  if (activeChange >= 0) revealCurrentChange(!preserveScroll);
}

function updateChangeNavigation() {
  previousChange.setAttribute('aria-disabled', String(activeChange <= 0));
  nextChange.setAttribute('aria-disabled', String(activeChange >= changeBlocks.length - 1));
  changePosition.textContent = `${activeChange + 1} из ${changeBlocks.length}`;
}

function revealCurrentChange(scroll = true) {
  const block = changeBlocks[activeChange];
  for (const cell of block.cells) cell.setAttribute('aria-current', 'true');
  if (!scroll) return;

  const rowBounds = block.firstCell.getBoundingClientRect();
  const viewportTop = resultScroll.getBoundingClientRect().top + resultScroll.clientTop;
  const headerHeight = diffHeader.offsetHeight;
  const visibleHeight = resultScroll.clientHeight - headerHeight;
  const offset = headerHeight + Math.max((visibleHeight - rowBounds.height) / 2, 0);
  resultScroll.scrollTop += rowBounds.top - viewportTop - offset;
}

function selectChange(index, scroll) {
  if (index < 0 || index >= changeBlocks.length) return;

  changeBlocks[activeChange]?.cells.forEach(cell => cell.removeAttribute('aria-current'));
  activeChange = index;
  updateChangeNavigation();
  revealCurrentChange(scroll);
}

function addSummaryLabel(label, style = '') {
  const item = document.createElement('span');
  item.className = `summary-label ${style}`;
  item.textContent = label;
  summary.append(item);
}

function renderResult(result) {
  lastResult = result;
  activeChange = -1;
  const removed = result.left.length - result.matched;
  const added = result.right.length - result.matched;
  const hasChanges = removed + added > 0;
  onlyChanges.disabled = !hasChanges;
  summary.replaceChildren();
  emptyState.hidden = result.rows.length > 0;
  emptyState.textContent = 'Вставьте текст хотя бы в одно поле.';

  if (hasChanges) {
    addSummaryLabel(`Слева −${removed}`, 'removed');
    addSummaryLabel(`Справа +${added}`, 'added');
    addSummaryLabel(`Совпало ${result.matched}`);
  } else if (result.rows.length) {
    addSummaryLabel(`Тексты совпадают · строк: ${result.matched}`);
  }

  renderRows();
}

function stopWorker() {
  if (!comparisonWorker) return;
  comparisonWorker.terminate();
  URL.revokeObjectURL(workerUrl);
  comparisonWorker = undefined;
  workerUrl = undefined;
}

function compare() {
  stopWorker();
  editors.forEach(refreshEditorSyntax);
  const left = leftInput.value;
  const right = rightInput.value;
  comparedSources = [left, right];
  updateComparisonNotice();

  if (left.length + right.length < 40000 || typeof Worker === 'undefined') {
    renderResult(textComparator.compare(left, right));
    return;
  }

  // A Blob lets the worker run when the page is opened directly from disk.
  try {
    const code = `const comparator = (${createComparator.toString()})();
      self.onmessage = ({ data }) => self.postMessage(comparator.compare(...data));`;
    workerUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    comparisonWorker = new Worker(workerUrl);
  } catch {
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    workerUrl = undefined;
    renderResult(textComparator.compare(left, right));
    return;
  }

  summary.textContent = 'Сравниваем строки…';
  onlyChanges.disabled = true;
  emptyState.hidden = true;
  resultScroll.hidden = true;
  activeChange = -1;
  changeBlocks = [];
  updateChangeNavigation();
  const activeWorker = comparisonWorker;
  activeWorker.onmessage = ({ data }) => {
    if (comparisonWorker !== activeWorker) return;
    stopWorker();
    renderResult(data);
  };
  activeWorker.onerror = event => {
    event.preventDefault();
    if (comparisonWorker !== activeWorker) return;
    stopWorker();
    renderResult(textComparator.compare(left, right));
  };
  activeWorker.postMessage([left, right]);
}

function updateComparisonNotice() {
  comparisonPending.hidden = !comparedSources ||
    (leftInput.value === comparedSources[0] && rightInput.value === comparedSources[1]);
}

function refreshSources() {
  editors.forEach(refreshEditorSyntax);
  updateComparisonNotice();
}

function loadExample() {
  const selectedExample = syntaxExamples[syntaxMode.value] ?? example;
  leftInput.value = selectedExample.left;
  rightInput.value = selectedExample.right;
  refreshSources();
}

function setSourcesExpanded(expanded) {
  sourceInputs.hidden = !expanded;
  sourceToggle.setAttribute('aria-expanded', String(expanded));
  sourceToggle.textContent = expanded ? 'Скрыть исходники' : 'Показать исходники';
  if (expanded) editors.forEach(syncEditorScroll);
}

function compareAndHideSources() {
  if (!leftInput.value && !rightInput.value) {
    compare();
    return;
  }
  const focusInSources = sourceInputs.contains(document.activeElement);
  setSourcesExpanded(false);
  compare();
  if (focusInSources) sourceToggle.focus({ preventScroll: true });
}

for (const divider of dividers) {
  const pane = divider.parentElement;
  let leftWidth = Number(divider.getAttribute('aria-valuenow'));
  let grabOffset;
  function setLeftWidth(percent) {
    leftWidth = Math.min(75, Math.max(25, percent));
    pane.style.setProperty('--left-width', `${leftWidth}%`);
    divider.setAttribute('aria-valuenow', String(leftWidth));
  }

  divider.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    const bounds = pane.getBoundingClientRect();
    grabOffset = event.clientX - (bounds.left + bounds.width * leftWidth / 100);
    divider.setPointerCapture(event.pointerId);
    divider.focus({ preventScroll: true });
    event.preventDefault();
  });
  divider.addEventListener('pointermove', event => {
    if (!divider.hasPointerCapture(event.pointerId)) return;
    const bounds = pane.getBoundingClientRect();
    setLeftWidth(Math.round((event.clientX - bounds.left - grabOffset) / bounds.width * 100));
  });
  divider.addEventListener('dblclick', () => setLeftWidth(50));
  divider.addEventListener('keydown', event => {
    const widths = { ArrowLeft: leftWidth - 5, ArrowRight: leftWidth + 5, Home: 25, End: 75 };
    if (!Object.hasOwn(widths, event.key)) return;
    event.preventDefault();
    setLeftWidth(widths[event.key]);
  });
}

for (const editor of editors) {
  const { input } = editor;
  input.addEventListener('input', () => {
    refreshEditorSyntax(editor);
    updateComparisonNotice();
  });
  input.addEventListener('scroll', () => syncEditorScroll(editor), { passive: true });
  input.addEventListener('compositionstart', () => {
    editor.composing = true;
    refreshEditorSyntax(editor);
  });
  input.addEventListener('compositionend', () => {
    editor.composing = false;
    refreshEditorSyntax(editor);
  });
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => syncEditorScroll(editor)).observe(input);
  }
}

document.querySelector('#load-example').addEventListener('click', loadExample);
document.querySelector('#swap-inputs').addEventListener('click', () => {
  [leftInput.value, rightInput.value] = [rightInput.value, leftInput.value];
  refreshSources();
});
document.querySelector('#clear-inputs').addEventListener('click', () => {
  leftInput.value = rightInput.value = '';
  refreshSources();
  leftInput.focus();
});
document.querySelector('#compare-button').addEventListener('click', compareAndHideSources);
sourceToggle.addEventListener('click', () => setSourcesExpanded(sourceInputs.hidden));
sidebarToggle.addEventListener('click', () => {
  const collapsed = document.body.classList.toggle('sidebar-collapsed');
  const label = collapsed ? 'Развернуть боковую панель' : 'Свернуть боковую панель';
  sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
  sidebarToggle.setAttribute('aria-label', label);
  sidebarToggle.title = label;
});
fontSizeSelect.addEventListener('change', () => {
  workspace.style.setProperty('--code-size', `${fontSizeSelect.value}px`);
  editors.forEach(syncEditorScroll);
});
syntaxMode.addEventListener('change', changeSyntaxMode);
changeSyntaxMode();
document.querySelector('#open-licenses').addEventListener('click', () => licensesDialog.showModal());
previousChange.addEventListener('click', () => selectChange(activeChange - 1, true));
nextChange.addEventListener('click', () => selectChange(activeChange + 1, true));
diffColumns.addEventListener('click', event => {
  const cell = event.target.closest('[data-change-block]');
  if (cell && document.getSelection()?.isCollapsed) selectChange(Number(cell.dataset.changeBlock), false);
});
diffColumns.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || !['Enter', ' '].includes(event.key)) return;
  const cell = event.target.closest('[data-change-block]');
  if (!cell) return;
  event.preventDefault();
  selectChange(Number(cell.dataset.changeBlock), false);
});
onlyChanges.addEventListener('change', () => renderRows());
wrapLines.addEventListener('change', () => workspace.classList.toggle('wrap-lines', wrapLines.checked));
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing && !licensesDialog.open) {
    event.preventDefault();
    compareAndHideSources();
  }
});

