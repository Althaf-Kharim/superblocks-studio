import { Language, Parser } from 'web-tree-sitter';

export type ArduinoSyntaxNode = {
  type: string;
  startIndex: number;
  endIndex: number;
  startLine: number;
};

const baseUrl = import.meta.env.BASE_URL;
let languagePromise: Promise<Language> | null = null;

async function cppLanguage(): Promise<Language> {
  if (!languagePromise) {
    languagePromise = (async () => {
      await Parser.init({
        locateFile: () => `${baseUrl}tree-sitter/web-tree-sitter.wasm`
      });
      return Language.load(`${baseUrl}tree-sitter/tree-sitter-cpp.wasm`);
    })();
  }
  return languagePromise;
}

export async function parseArduinoSyntaxTree(source: string): Promise<ArduinoSyntaxNode[]> {
  const language = await cppLanguage();
  const parser = new Parser();
  parser.setLanguage(language);
  const tree = parser.parse(source);
  if (!tree) {
    parser.delete();
    throw new Error('The Arduino syntax tree could not be created.');
  }
  const nodes: ArduinoSyntaxNode[] = [];
  const visit = (node: { type: string; startIndex: number; endIndex: number; startPosition: { row: number }; namedChildren: unknown[] }) => {
    if (['function_definition', 'struct_specifier', 'class_specifier', 'preproc_function_def'].includes(node.type)) {
      nodes.push({ type: node.type, startIndex: node.startIndex, endIndex: node.endIndex, startLine: node.startPosition.row + 1 });
    }
    for (const child of node.namedChildren as typeof node[]) visit(child);
  };
  visit(tree.rootNode);
  tree.delete();
  parser.delete();
  return nodes;
}
