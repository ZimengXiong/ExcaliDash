export const isDrawingFile = (file: Pick<File, "name">): boolean => {
  const name = file.name.toLowerCase();
  return name.endsWith(".json") || name.endsWith(".excalidraw");
};
