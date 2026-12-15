"""Town sign of the landing page meadow (scene.js signDraw) as a 1x pixel sprite: parchment board
on two posts. The scene draws its sprites 1:1, the board text stays canvas text in the pixel font.

Usage: python3 scripts/scene-sign.py   (writes assets/scene/sign.png, 132 x 114, foot at 66/114)
"""
import random

from PIL import Image

W, H = 132, 114
INK = (43, 26, 14)
PAPER, PAPER_LO, PAPER_HI = (234, 214, 164), (214, 189, 132), (255, 245, 214)
SPECK_DK, SPECK_LT, EDGE_L, EDGE_R = (222, 199, 146), (243, 227, 184), (246, 234, 196), (219, 196, 140)
WOOD, WOOD_SH, WOOD_LT, GRAIN = (138, 90, 43), (92, 57, 23), (164, 112, 58), (112, 70, 30)
NAIL, NAIL_LT = (90, 65, 32), (138, 106, 58)


def main():
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    px = im.load()
    rnd = random.Random(11112026)

    def rect(x0, y0, x1, y1, c):  # inclusive
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                px[x, y] = (*c, 255)

    # posts behind the board, light from the left, grain every few pixels
    for p in (22, 103):
        rect(p - 1, 12, p + 6, H - 1, INK)
        rect(p, 13, p + 3, H - 2, WOOD)
        rect(p, 13, p, H - 2, WOOD_LT)
        rect(p + 4, 13, p + 5, H - 2, WOOD_SH)
        for y in range(80, H - 3, 5):
            x = p + 1 + rnd.randrange(3)
            px[x, y] = (*GRAIN, 255)
            px[x, y + 1] = (*GRAIN, 255)

    # board: ink frame, parchment with a lit top and left edge and a worn lower edge
    rect(0, 0, W - 1, 77, INK)
    rect(2, 2, W - 3, 75, PAPER)
    for _ in range(170):
        x, y = rnd.randrange(3, W - 3), rnd.randrange(4, 71)
        px[x, y] = (*(SPECK_DK if rnd.random() < 0.55 else SPECK_LT), 255)
    rect(2, 4, 2, 71, EDGE_L)
    rect(W - 3, 4, W - 3, 71, EDGE_R)
    rect(2, 72, W - 3, 75, PAPER_LO)
    for x in range(4, W - 4, 7):  # a few dents in the worn edge
        px[x + rnd.randrange(3), 72] = (*SPECK_DK, 255)
    rect(2, 2, W - 3, 3, PAPER_HI)
    # rule under the title
    rect(12, 24, W - 13, 25, INK)
    # four nails
    for nx, ny in ((6, 6), (W - 9, 6), (6, 69), (W - 9, 69)):
        rect(nx, ny, nx + 2, ny + 2, NAIL)
        px[nx, ny] = (*NAIL_LT, 255)
        px[nx + 1, ny + 1] = (*INK, 255)

    im.save('assets/scene/sign.png', optimize=True)
    print(f'assets/scene/sign.png {W}x{H}')


if __name__ == '__main__':
    main()
