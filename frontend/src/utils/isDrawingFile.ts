export const isSceneImageFile = (file: Pick<File, "name">): boolean =>
  /\.(png|svg)$/i.test(file.name);

export const isDrawingFile = (file: Pick<File, "name">): boolean =>
  /\.(json|excalidraw)$/i.test(file.name) || isSceneImageFile(file);
