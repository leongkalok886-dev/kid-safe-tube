#!/usr/bin/env python3
"""Generate Android TV launcher icons and Leanback banners for KidSafeTube."""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT_DIR = Path(__file__).resolve().parent
REPO_ROOT = ROOT_DIR.parent
SOURCE_ICON = REPO_ROOT / "public" / "icons" / "icon-512.png"
RES_DIR = ROOT_DIR / "res"
FONT_PATH = Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc")


def load_cjk_font(size: int) -> ImageFont.FreeTypeFont:
    if FONT_PATH.exists():
        # Index 4 is Noto Sans CJK HK, index 3 is TC in Ubuntu's NotoSansCJK-Bold.ttc
        for idx in (4, 3, 0):
            try:
                font = ImageFont.truetype(str(FONT_PATH), size=size, index=idx)
                name = font.getname()[0]
                if "HK" in name or "TC" in name or idx == 0:
                    return font
            except Exception:
                continue
    return ImageFont.load_default()


def create_round_icon(square_img: Image.Image) -> Image.Image:
    size = square_img.size[0]
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, size - 1, size - 1), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(square_img.convert("RGBA"), (0, 0), mask)
    return out


def generate_icons(base_icon: Image.Image) -> None:
    densities = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    for folder, px in densities.items():
        out_dir = RES_DIR / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        resized = base_icon.resize((px, px), Image.Resampling.LANCZOS)
        resized.save(out_dir / "ic_launcher.png", "PNG", optimize=True)
        round_icon = create_round_icon(resized)
        round_icon.save(out_dir / "ic_launcher_round.png", "PNG", optimize=True)


def blend_banner(base_icon: Image.Image, width: int, height: int) -> Image.Image:
    # Sample exact background color from source bear icon corner
    bg_rgb = base_icon.convert("RGB").getpixel((8, 8))
    canvas = Image.new("RGBA", (width, height), (*bg_rgb, 255))

    # Subtle warm spotlight behind the mascot on the left and slight vignette gradient
    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    ov_draw = ImageDraw.Draw(overlay)

    # Darker right edge subtle depth band
    right_shade = (
        max(0, bg_rgb[0] - 18),
        max(0, bg_rgb[1] - 20),
        max(0, bg_rgb[2] - 20),
        90,
    )
    ov_draw.ellipse(
        (int(width * 0.35), int(-height * 0.2), int(width * 1.15), int(height * 1.25)),
        fill=right_shade,
    )

    # Warm soft highlight circle behind bear
    glow_color = (255, 245, 214, 48)
    cx = int(width * 0.23)
    cy = int(height * 0.50)
    r = int(height * 0.43)
    ov_draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=glow_color)
    overlay = overlay.filter(ImageFilter.GaussianBlur(radius=max(6, height // 14)))
    canvas = Image.alpha_composite(canvas, overlay)

    # Crop central mascot area tightly (bear + play button sits around 14%..86% of icon)
    iw, ih = base_icon.size
    crop_box = (
        int(iw * 0.14),
        int(ih * 0.14),
        int(iw * 0.86),
        int(ih * 0.86),
    )
    mascot_crop = base_icon.crop(crop_box).convert("RGBA")

    mascot_size = int(height * 0.80)
    mascot_resized = mascot_crop.resize((mascot_size, mascot_size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (mascot_size, mascot_size), 0)
    m_draw = ImageDraw.Draw(mask)
    pad = max(2, mascot_size // 20)
    m_draw.ellipse((pad, pad, mascot_size - pad, mascot_size - pad), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(radius=max(2, mascot_size // 28)))

    mascot_x = int(width * 0.055)
    mascot_y = (height - mascot_size) // 2
    canvas.paste(mascot_resized, (mascot_x, mascot_y), mask)

    # Text block on the right with comfortable TV safe-zone padding
    text_x = mascot_x + mascot_size + int(width * 0.025)
    title = "乖乖睇"
    subtitle = "KidSafeTube TV"

    title_font = load_cjk_font(max(26, int(height * 0.235)))
    sub_font = load_cjk_font(max(12, int(height * 0.085)))

    # Measure title & subtitle pill to center vertically as a balanced block
    tmp_draw = ImageDraw.Draw(canvas)
    t_bbox = tmp_draw.textbbox((0, 0), title, font=title_font)
    t_w = t_bbox[2] - t_bbox[0]
    t_h = t_bbox[3] - t_bbox[1]

    s_bbox = tmp_draw.textbbox((0, 0), subtitle, font=sub_font)
    s_w = s_bbox[2] - s_bbox[0]
    s_h = s_bbox[3] - s_bbox[1]

    pill_px = max(10, int(width * 0.028))
    pill_py = max(5, int(height * 0.032))
    pill_w = s_w + pill_px * 2
    pill_h = s_h + pill_py * 2
    gap_y = max(8, int(height * 0.06))

    block_h = t_h + gap_y + pill_h
    block_top = (height - block_h) // 2 - t_bbox[1] // 2

    # Soft shadow for crisp 10-foot TV readability
    shadow_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    sh_draw = ImageDraw.Draw(shadow_layer)
    sh_offset = max(2, height // 85)
    sh_draw.text((text_x, block_top + sh_offset), title, font=title_font, fill=(14, 48, 50, 145))
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=max(2, height // 90)))
    canvas = Image.alpha_composite(canvas, shadow_layer)

    draw = ImageDraw.Draw(canvas)
    # Draw crisp white title
    draw.text((text_x, block_top), title, font=title_font, fill=(255, 255, 255, 255))

    # Warm honey-gold pill badge centered beneath title matching bear's play button
    pill_x1 = text_x + (t_w - pill_w) // 2
    pill_y1 = block_top + t_bbox[3] + gap_y
    pill_x2 = pill_x1 + pill_w
    pill_y2 = pill_y1 + pill_h
    draw.rounded_rectangle(
        (pill_x1, pill_y1, pill_x2, pill_y2),
        radius=pill_h // 2,
        fill=(249, 210, 92, 255),
    )

    sub_x = pill_x1 + pill_px - s_bbox[0]
    sub_y = pill_y1 + pill_py - s_bbox[1]
    draw.text((sub_x, sub_y), subtitle, font=sub_font, fill=(74, 48, 22, 255))
    return canvas.convert("RGB")


def generate_banners(base_icon: Image.Image) -> None:
    banner_sizes = {
        "drawable-xhdpi": (320, 180),
        "drawable-xxhdpi": (480, 270),
        "drawable-xxxhdpi": (640, 360),
    }
    for folder, (w, h) in banner_sizes.items():
        out_dir = RES_DIR / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        banner = blend_banner(base_icon, w, h)
        banner.save(out_dir / "tv_banner.png", "PNG", optimize=True)


def main() -> None:
    if not SOURCE_ICON.exists():
        raise FileNotFoundError(f"Missing source icon: {SOURCE_ICON}")
    base_icon = Image.open(SOURCE_ICON).convert("RGBA")
    generate_icons(base_icon)
    generate_banners(base_icon)
    print("Generated Android TV icons and banners successfully.")


if __name__ == "__main__":
    main()
