type EditorModule = { default: typeof import("./pages/Editor").Editor };

let editorModule: Promise<EditorModule> | undefined;

export const preloadEditor = () =>
  (editorModule ??= import("./pages/Editor")
    .then(({ Editor }) => ({ default: Editor }))
    .catch((error) => {
      editorModule = undefined;
      throw error;
    }));

// Forget a failed (or stale) chunk load so the next attempt imports again.
export const resetEditorModule = () => {
  editorModule = undefined;
};

type NetworkInformation = { saveData?: boolean; effectiveType?: string };

export const isSlowConnection = (): boolean => {
  const { connection } = navigator as { connection?: NetworkInformation };
  return (
    connection?.saveData === true ||
    ["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? "")
  );
};

export const directDrawingId = (pathname: string): string | null =>
  /^\/(?:editor|shared)\/([\w-]+)\/?$/.exec(pathname)?.[1] ?? null;
