'use strict';

const syntaxExamples = {
  bsl: {
    left: [
      '&НаСервере',
      'Процедура ПоказатьСумму(Сумма) Экспорт',
      '    // Сообщаем только о положительной сумме.',
      '    Если Сумма > 0 Тогда',
      '        Сообщить("Сумма: " + Строка(Сумма));',
      '    КонецЕсли;',
      'КонецПроцедуры',
    ].join('\n'),
    right: [
      '&НаСервере',
      'Процедура ПоказатьСумму(Сумма) Экспорт',
      '    // Показываем суммы от ста рублей.',
      '    Если Сумма >= 100 Тогда',
      '        Сообщить("К оплате: " + Строка(Сумма));',
      '    КонецЕсли;',
      'КонецПроцедуры',
    ].join('\n'),
  },
  sdbl: {
    left: [
      'ВЫБРАТЬ',
      '    Товары.Код,',
      '    Товары.Наименование',
      'ИЗ',
      '    Справочник.Номенклатура КАК Товары',
      'ГДЕ',
      '    Товары.Наименование ПОДОБНО &Шаблон',
    ].join('\n'),
    right: [
      'ВЫБРАТЬ ПЕРВЫЕ 20',
      '    Товары.Код,',
      '    Товары.Наименование',
      'ИЗ',
      '    Справочник.Номенклатура КАК Товары',
      'ГДЕ',
      '    Товары.Наименование ПОДОБНО &Шаблон',
      'УПОРЯДОЧИТЬ ПО Товары.Наименование',
    ].join('\n'),
  },
};

let syntaxRegistry;

async function loadSyntaxGrammar(mode) {
  if (!syntaxRegistry) {
    const bytes = Uint8Array.from(atob(bundledOnigData), character => character.charCodeAt(0));
    const onigLib = onig.loadWASM(bytes.buffer).then(() => ({
      createOnigScanner: onig.createOnigScanner,
      createOnigString: onig.createOnigString,
    }));
    syntaxRegistry = new vscodetextmate.Registry({
      onigLib,
      loadGrammar: async scope => bundled1CGrammars.find(grammar => grammar.scopeName === scope),
    });
  }
  return syntaxRegistry.loadGrammar(`source.${mode}`);
}

function syntaxClass(scopes) {
  for (let index = scopes.length - 1; index > 0; index--) {
    const scope = scopes[index];
    if (scope.startsWith('comment.')) return 'syntax-comment';
    if (scope.startsWith('string.') || scope.startsWith('constant.character.escape.')) return 'syntax-string';
    if (scope.startsWith('constant.')) return 'syntax-number';
    if (/^(keyword\.other\.(preprocessor|section)|storage\.(type\.annotation|modifier\.directive)|variable\.annotation)\./.test(scope)) return 'syntax-directive';
    if (scope.startsWith('keyword.') || scope.startsWith('storage.')) return 'syntax-keyword';
    if (/^(entity\.name|support|variable\.parameter)\./.test(scope)) return 'syntax-name';
  }
  return '';
}

function tokenizeSyntax(lines, grammar) {
  let state = null;
  return lines.map(line => {
    const result = grammar.tokenizeLine(line, state);
    state = result.ruleStack;
    const ranges = [];

    for (const token of result.tokens) {
      const style = syntaxClass(token.scopes);
      const end = Math.min(line.length, token.endIndex);
      if (!style || token.startIndex >= end) continue;

      const previous = ranges.at(-1);
      if (previous?.end === token.startIndex && previous.style === style) previous.end = end;
      else ranges.push({ start: token.startIndex, end, style });
    }
    return ranges;
  });
}

// Diff spans and grammar ranges can cross each other. Split at both sets of boundaries.
function appendSyntax(target, line, ranges = [], segments = null) {
  if (!ranges.length && !segments) {
    target.append(line);
    return;
  }

  let index = 0;
  let position = 0;
  for (const [part, changed] of segments ?? [[line, false]]) {
    const end = position + part.length;
    const destination = changed ? document.createElement('mark') : target;

    while (position < end) {
      const range = ranges[index];
      if (!range || range.start >= end) {
        destination.append(line.slice(position, end));
        position = end;
      } else if (position < range.start) {
        destination.append(line.slice(position, range.start));
        position = range.start;
      } else {
        const stop = Math.min(end, range.end);
        const span = document.createElement('span');
        span.className = range.style;
        span.textContent = line.slice(position, stop);
        destination.append(span);
        position = stop;
        if (position === range.end) index++;
      }
    }

    if (changed) target.append(destination);
  }
}
