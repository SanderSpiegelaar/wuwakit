import { ShareImage } from "../share-image";
export const alt = "How WuWaKit works";
export const size = { width: 1200, height: 630 };
export default function Image() {
  return ShareImage(alt);
}
