"""Poly Haven HDRI previews (CC0, 8K tone-mapped equirect JPG) -> the arenas' surround images; brand badges, number
plates and shop lettering are painted out (REMOVE: azimuth from/to, angle below the horizon from/to, degrees).
Usage: python3 tools/arena/photo.py <dir with the jpgs> <out dir> [id ..]   (credits: public/assets/arena/real/CREDITS.md; needs opencv)"""
import sys
import cv2
import numpy as np
SRC = {'halle': 'empty_warehouse_01', 'parkhaus': 'parking_garage', 'altstadt': 'cobblestone_street_night', 'deck': 'rooftop_night'}
REMOVE = {
    'parkhaus': [(71, 74, .3, 3.8), (68.5, 75.5, 6.4, 9), (143, 146.5, .6, 3), (141.5, 148.5, 5.8, 8.4), (137.5, 141, 3, 4.8), (258, 263.5, 1.7, 3.4), (334.5, 337.5, 2.9, 4.6), (67, 69, 0, 1.2), (77.5, 80, 0, 1.2)],
    'altstadt': [(187, 203.2, -8, 2.2), (0, 1.6, 9.4, 12), (0, 2.8, 12, 14.4), (219.8, 223, 12.2, 14.4), (217.6, 224.6, 14.7, 17.6), (357.6, 360, 11, 13.8), (79.5, 85.5, -2.4, 1.6)],
}
src, out = sys.argv[1], sys.argv[2]
for k in sys.argv[3:] or SRC:
    im = cv2.imread(f'{src}/{SRC[k]}.jpg')
    H, W = im.shape[:2]
    for a0, a1, d0, d1 in REMOVE.get(k, []):
        x0, x1, y0, y1 = [int(v) for v in (a0 / 360 * W, a1 / 360 * W, (.5 + d0 / 180) * H, (.5 + d1 / 180) * H)]
        p = 24
        X0, Y0, X1, Y1 = max(0, x0 - p), y0 - p, min(W, x1 + p), y1 + p
        roi = im[Y0:Y1, X0:X1]
        mask = np.zeros(roi.shape[:2], np.uint8)
        mask[y0 - Y0:y1 - Y0, x0 - X0:x1 - X0] = 255
        fill = cv2.inpaint(roi, mask, 9, cv2.INPAINT_TELEA)
        soft = cv2.GaussianBlur(fill, (0, 0), 9)
        w = cv2.GaussianBlur(mask, (0, 0), 3)[..., None] / 255.
        im[Y0:Y1, X0:X1] = (roi * (1 - w) + (soft * .8 + fill * .2) * w).astype(np.uint8)
    im = im.astype(np.float32)
    sharp = lambda a, s, k_: np.clip(a + (a - cv2.GaussianBlur(a, (0, 0), s)) * k_, 0, 255)
    cv2.imwrite(f'{out}/{k}.jpg', sharp(im, 1.2, .6), [cv2.IMWRITE_JPEG_QUALITY, 80, cv2.IMWRITE_JPEG_OPTIMIZE, 1])
    cv2.imwrite(f'{out}/{k}.m.jpg', sharp(cv2.resize(im, (4096, 2048), interpolation=cv2.INTER_AREA), 1.0, .5), [cv2.IMWRITE_JPEG_QUALITY, 82, cv2.IMWRITE_JPEG_OPTIMIZE, 1])
