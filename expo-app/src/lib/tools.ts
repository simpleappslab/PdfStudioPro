import type {IconName} from '@/components/icon';

export type ToolId = 'mark' | 'sign' | 'form' | 'stamp' | 'numbers' | 'arrange' | 'merge' | 'split' | 'photos' | 'word' | 'read' | 'compress' | 'redact' | 'password';
export type Tool = {id: ToolId; group: 'edit' | 'pages' | 'convert' | 'protect'; icon: IconName; name: string; meta: string};

export const tools: Tool[] = [
  {id: 'mark', group: 'edit', icon: 'highlight', name: 'Mark up', meta: 'Highlight, draw, write'},
  {id: 'form', group: 'edit', icon: 'form', name: 'Fill in a form', meta: 'Type into the boxes'},
  {id: 'stamp', group: 'edit', icon: 'stamp', name: 'Stamp or watermark', meta: 'Paid, Draft or your own'},
  {id: 'numbers', group: 'edit', icon: 'number', name: 'Page numbers', meta: 'On every page, where you like'},
  {id: 'sign', group: 'edit', icon: 'sign', name: 'Sign', meta: 'Add your signature'},
  {id: 'arrange', group: 'pages', icon: 'pages', name: 'Arrange pages', meta: 'Move, rotate, delete'},
  {id: 'merge', group: 'pages', icon: 'merge', name: 'Merge PDFs', meta: 'Join files into one'},
  {id: 'split', group: 'pages', icon: 'split', name: 'Split a PDF', meta: 'Pull pages into a new file'},
  {id: 'read', group: 'convert', icon: 'read', name: 'Read text in a scan', meta: 'Copy and search the words'},
  {id: 'photos', group: 'convert', icon: 'photo', name: 'Photos to PDF', meta: 'Pick from your photos'},
  {id: 'word', group: 'convert', icon: 'word', name: 'PDF to Word', meta: 'Text you can edit'},
  {id: 'compress', group: 'convert', icon: 'compress', name: 'Compress', meta: 'Smaller for email'},
  {id: 'redact', group: 'protect', icon: 'redact', name: 'Black out text', meta: 'Removes private words for good'},
  {id: 'password', group: 'protect', icon: 'lock', name: 'Password', meta: 'Lock a PDF, or unlock one'},
];
export const groups = [{id: 'edit', name: 'Edit'}, {id: 'pages', name: 'Pages'}, {id: 'convert', name: 'Convert'}, {id: 'protect', name: 'Protect'}] as const;
/** The four people use most, shown first on the Tools screen. */
export const favourites: ToolId[] = ['read', 'arrange', 'merge', 'compress'];
