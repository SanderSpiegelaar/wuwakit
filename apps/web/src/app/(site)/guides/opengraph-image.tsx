import { guides } from "@/app/routes";
import { ShareImage } from "../share-image";
export const alt = guides.label;
export const size = { width: 1200, height: 630 };
export default function Image() {
  return ShareImage(alt);
}
