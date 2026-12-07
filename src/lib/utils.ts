import { createCn } from "cn/config";

/**
 * Class merging that knows the app's own text sizes (globals.css --text-13, --text-15). Without this, `text-13`
 * was taken for a text colour and dropped `text-primary-foreground` from a small primary button (black on black).
 */
export const cn = createCn({ extend: { classGroups: { "font-size": [{ text: ["13", "15"] }] } } });
