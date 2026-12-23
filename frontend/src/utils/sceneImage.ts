import { toast } from "sonner";
import { translateCurrent } from "../i18n";
import { withSceneMimeType } from "../pages/editor/droppedScenes";

export const loadSceneFromImage = async (file: File) => {
  const { loadFromBlob } = await import("@excalidraw/excalidraw");
  try {
    return await loadFromBlob(withSceneMimeType(file), null, null);
  } catch (error) {
    const hasNoScene =
      (error as { code?: unknown } | null)?.code ===
      "IMAGE_NOT_CONTAINS_SCENE_DATA";
    const message = translateCurrent(
      hasNoScene
        ? "import.errors.noEmbeddedScene"
        : "import.errors.unreadableImageScene",
      { name: file.name },
    );
    toast.error(message);
    throw new Error(message, { cause: error });
  }
};
