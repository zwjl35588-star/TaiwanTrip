#!/usr/bin/env python3
"""Build the 1200 × 630 social card from the licensed Taipei hero photo."""
from argparse import ArgumentParser
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = ArgumentParser()
    parser.add_argument("--font", default="/System/Library/Fonts/Hiragino Sans GB.ttc")
    options = parser.parse_args()
    canvas = ImageOps.fit(Image.open(ROOT / "assets/hero/taipei.jpg").convert("RGB"),
                          (1200, 630), method=Image.Resampling.LANCZOS)
    shade = Image.new("RGBA", canvas.size)
    draw = ImageDraw.Draw(shade)
    for x in range(canvas.width):
        opacity = round(230 * (1 - x / canvas.width) ** 1.8 + 12)
        draw.line((x, 0, x, canvas.height), fill=(10, 29, 27, opacity))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), shade)
    draw = ImageDraw.Draw(canvas)
    header = ImageFont.truetype(options.font, 25)
    title = ImageFont.truetype(options.font, 62, index=1)
    caption = ImageFont.truetype(options.font, 24)
    credit = ImageFont.truetype(options.font, 13)
    draw.line((78, 154, 150, 154), fill="#a9ddc5", width=3)
    draw.text((78, 167), "台湾互动攻略地图 · V2.2", font=header, fill="#d4f0e2")
    draw.text((75, 227), "定制你的台湾", font=title, fill="white")
    draw.text((75, 305), "西线之旅", font=title, fill="white")
    draw.text((80, 418), "3 / 5 / 7 / 9 天路线  ·  DIY 排期", font=caption, fill="#d9ede3")
    draw.text((1170, 603), "© CEphoto, Uwe Aranas · CC BY-SA 3.0", font=credit, fill="#e5eee7", anchor="rs")
    canvas.convert("RGB").save(ROOT / "assets/og-cover.jpg", quality=86, optimize=True, progressive=True)


if __name__ == "__main__":
    main()
