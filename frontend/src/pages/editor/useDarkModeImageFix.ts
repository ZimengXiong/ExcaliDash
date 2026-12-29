import { useLayoutEffect } from "react";
import { installDarkModeImageFix } from "./darkModeImageFix";

export const useDarkModeImageFix = (): void => {
  useLayoutEffect(() => installDarkModeImageFix(), []);
};
