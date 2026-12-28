"""Read two local PNGs. No uploads, resampling or changes to the originals."""
import json
import sys
from argparse import ArgumentParser


def compare(source, target, tile, tolerance):
    from PIL import Image, ImageChops

    with Image.open(source, formats=["PNG"]) as left, Image.open(target, formats=["PNG"]) as right:
        if left.size != right.size:
            return dict(status="review", reason="dimensions", source=left.size, target=right.size)
        if left.width * left.height > 32000000:
            raise ValueError("Export smaller matching regions (up to 32 million pixels)")
        # Premultiplied RGB ignores hidden colors. Compare alpha independently.
        delta = ImageChops.difference(left.convert("RGBa"), right.convert("RGBa"))
        red, green, blue, alpha = delta.split()
        peak = ImageChops.lighter(ImageChops.lighter(red, green), ImageChops.lighter(blue, alpha))
        mask = peak.point(lambda v: 255 if v > tolerance else 0)
        areas = []
        total = 0
        for y in range(0, left.height, tile):
            for x in range(0, left.width, tile):
                region = mask.crop((x, y, min(x+tile, left.width), min(y+tile, left.height)))
                bounds = region.getbbox()
                if bounds:
                    count = region.histogram()[255]
                    total += count
                    x1, y1, x2, y2 = bounds
                    areas.append(dict(box=[x+x1, y+y1, x+x2, y+y2], pixels=count))
        areas.sort(key=lambda a: -a["pixels"])
        return dict(status="review" if total else "within_tolerance", size=left.size,
                    tolerance=tolerance, changedPixels=total, regions=areas)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("source")
    parser.add_argument("target")
    parser.add_argument("--tile", type=int, default=64)
    parser.add_argument("--tolerance", type=int, default=16)
    args = parser.parse_args()
    try:
        if not (16 <= args.tile <= 1024 and 0 <= args.tolerance < 255):
            raise ValueError("Use tile 16..1024 and tolerance 0..254")
        report = compare(args.source, args.target, args.tile, args.tolerance)
    except (ImportError, OSError, ValueError) as exc:
        print(json.dumps(dict(status="error", reason=str(exc))))
        return 2
    print(json.dumps(report))
    return int(report["status"] == "review")


if __name__ == "__main__":
    sys.exit(main())
