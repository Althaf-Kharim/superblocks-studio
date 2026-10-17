export type SourceSpan = {
  start: number;
  end: number;
  line: number;
};

export type ArduinoFunctionModel = SourceSpan & {
  name: string;
  returnType: string;
  parameters: string;
  source: string;
};

export type ArduinoRawSectionModel = SourceSpan & {
  kind: 'class' | 'struct';
  name: string;
  source: string;
};

export type ArduinoMacroModel = SourceSpan & {
  name: string;
  source: string;
};

export type ArduinoCallbackModel = SourceSpan & {
  macro: string;
  channel: string;
  source: string;
};

export type ArduinoDocumentModel = {
  source: string;
  includes: Array<SourceSpan & { header: string }>;
  functions: ArduinoFunctionModel[];
  preservedSections: ArduinoRawSectionModel[];
  functionMacros: ArduinoMacroModel[];
  callbacks: ArduinoCallbackModel[];
};

function lineAt(source: string, offset: number): number {
  return source.slice(0, offset).split('\n').length;
}

function closeBrace(source: string, openingOffset: number): number {
  let depth = 1;
  let quote = '';
  let lineComment = false;
  let blockComment = false;

  for (let index = openingOffset + 1; index < source.length; index += 1) {
    const character = source[index];
    const next = source[index + 1];
    const previous = source[index - 1];
    if (lineComment) {
      if (character === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (character === '*' && next === '/') {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (character === quote && previous !== '\\') quote = '';
      continue;
    }
    if (character === '/' && next === '/') {
      lineComment = true;
      index += 1;
      continue;
    }
    if (character === '/' && next === '*') {
      blockComment = true;
      index += 1;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '{') {
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }

  return source.length;
}

export function parseArduinoDocument(source: string): ArduinoDocumentModel {
  const includes = Array.from(
    source.matchAll(/^\s*#include\s*[<\"]([^>\"]+)[>\"]/gm),
    match => ({
      header: match[1],
      start: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
      line: lineAt(source, match.index ?? 0)
    })
  );
  const functions: ArduinoFunctionModel[] = [];
  const preservedSections: ArduinoRawSectionModel[] = [];
  const functionMacros: ArduinoMacroModel[] = [];
  const callbacks: ArduinoCallbackModel[] = [];
  const header = /\b((?:(?:const|static|unsigned|signed|volatile)\s+)*(?:void|bool|char|short|int|long|float|double|String|size_t|u?int(?:8|16|32|64)_t|[A-Z][A-Za-z0-9_]*)(?:\s*[*&])?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{/g;
  let match: RegExpExecArray | null = null;

  while ((match = header.exec(source))) {
    const start = match.index;
    const end = closeBrace(source, header.lastIndex - 1);
    functions.push({
      name: match[2],
      returnType: match[1],
      parameters: match[3].trim(),
      source: source.slice(start, end),
      start,
      end,
      line: lineAt(source, start)
    });
    header.lastIndex = end;
  }

  const sectionHeader = /\b(class|struct)\s+([A-Za-z_][A-Za-z0-9_]*)[^;{]*\{/g;
  while ((match = sectionHeader.exec(source))) {
    const start = match.index;
    let end = closeBrace(source, sectionHeader.lastIndex - 1);
    while (/\s/.test(source[end] ?? '')) end += 1;
    if (source[end] === ';') end += 1;
    preservedSections.push({
      kind: match[1] as 'class' | 'struct',
      name: match[2],
      source: source.slice(start, end),
      start,
      end,
      line: lineAt(source, start)
    });
    sectionHeader.lastIndex = end;
  }

  const macroHeader = /^\s*#define\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^\n]*$/gm;
  while ((match = macroHeader.exec(source))) {
    const start = match.index ?? 0;
    let end = source.indexOf('\n', start);
    if (end < 0) end = source.length;
    while (/\\\s*$/.test(source.slice(start, end))) {
      const nextLineStart = Math.min(end + 1, source.length);
      const nextLineEnd = source.indexOf('\n', nextLineStart);
      end = nextLineEnd < 0 ? source.length : nextLineEnd;
    }
    functionMacros.push({
      name: match[1],
      source: source.slice(start, end).trimEnd(),
      start,
      end,
      line: lineAt(source, start)
    });
  }

  const callbackHeader = /\b(BLYNK_WRITE)\s*\(([^)]*)\)\s*\{/g;
  while ((match = callbackHeader.exec(source))) {
    const start = match.index ?? 0;
    const end = closeBrace(source, callbackHeader.lastIndex - 1);
    callbacks.push({
      macro: match[1],
      channel: match[2].trim(),
      source: source.slice(start, end),
      start,
      end,
      line: lineAt(source, start)
    });
    callbackHeader.lastIndex = end;
  }

  return { source, includes, functions, preservedSections, functionMacros, callbacks };
}
