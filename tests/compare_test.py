import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from PIL import Image


class VisualReview(unittest.TestCase):
    def test_review_and_exit_codes(self):
        with tempfile.TemporaryDirectory() as folder:
            left, right = [str(Path(folder) / name) for name in ("left.png", "right.png")]
            image = Image.new("RGBA", (96, 64))
            image.save(left)

            def compare(expected):
                command = Path(__file__).resolve().parents[1] / "scripts" / "migrate.cjs"
                job = dict(action="compare", source=left, destination=right)
                run = subprocess.run(["node", str(command)], input=json.dumps(job),
                                     text=True, capture_output=True)
                self.assertEqual(run.returncode, expected, run.stdout)
                return json.loads(run.stdout)

            self.assertEqual(compare(2)["status"], "error")
            image.putpixel((90, 1), (255, 0, 0, 0))
            image.save(right)
            self.assertEqual(compare(0)["changedPixels"], 0)
            image.putpixel((71, 2), (0, 0, 0, 255))
            image.save(right)
            self.assertEqual(compare(1)["regions"], [{"box": [71, 2, 72, 3], "pixels": 1}])
            Image.new("RGB", (10, 10)).save(right)
            self.assertEqual(compare(1)["reason"], "dimensions")


if __name__ == "__main__":
    unittest.main()
