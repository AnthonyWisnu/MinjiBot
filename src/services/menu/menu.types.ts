export interface MenuSection {
  title: string;
  items: string[];
}

export interface SearchableMenuEntry {
  usage: string;
  primaryCommand: string;
  mentionedCommands: string[];
  category: string;
}
