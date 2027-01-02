type ChromeBookmarkNode = {
  id: string;
  parentId?: string;
  index?: number;
  url?: string;
  title: string;
  dateAdded?: number;
  children?: ChromeBookmarkNode[];
};

type ChromeBookmarkChanges = {
  title?: string;
  url?: string;
};

type ChromeStorageArea = {
  get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  clear(): Promise<void>;
};

type ChromeEvent = {
  addListener(callback: (...args: unknown[]) => void): void;
  removeListener(callback: (...args: unknown[]) => void): void;
};

interface ChromeGlobal {
  runtime?: {
    id?: string;
    getURL(path: string): string;
    sendMessage(message: 'bookmark-tree' | { type: 'publish-bookmarks'; version: string; tree: string }): Promise<unknown>;
  };
  bookmarks?: {
    getTree(): Promise<ChromeBookmarkNode[]>;
    getChildren(id: string): Promise<ChromeBookmarkNode[]>;
    update(id: string, changes: ChromeBookmarkChanges): Promise<ChromeBookmarkNode>;
    remove(id: string): Promise<void>;
    create(bookmark: { parentId?: string; index?: number; title?: string; url?: string }): Promise<ChromeBookmarkNode>;
    move(id: string, destination: { parentId?: string; index?: number }): Promise<ChromeBookmarkNode>;
    onCreated: ChromeEvent;
    onRemoved: ChromeEvent;
    onChanged: ChromeEvent;
    onMoved: ChromeEvent;
    onChildrenReordered: ChromeEvent;
    onImportBegan: ChromeEvent;
    onImportEnded: ChromeEvent;
  };
  storage?: {
    local: ChromeStorageArea;
    onChanged: {
      addListener(listener: (changes: Record<string, { newValue?: unknown }>, area: string) => void): void;
    };
  };
}

declare const chrome: ChromeGlobal | undefined;
