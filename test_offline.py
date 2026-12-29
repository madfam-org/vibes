"""Prove local graphs can travel together without a service or comparison pack."""

import html
import json
import tempfile
import unittest
from pathlib import Path

import offline


class PlayerTest(unittest.TestCase):
    def test_preserve_every_notice_and_both_font_copyrights(self):
        page = offline.template().decode()
        notices = html.unescape(page.split('<pre tabindex="0">')[1].split('</pre>')[0])
        for name in ("NOTICE", "LICENSE", "projects/LICENSE"):
            self.assertIn((offline.ROOT / name).read_text(), notices)
        for family in ("amarante", "figtree"):
            text = (offline.ROOT / "notices" / f"{family}-OFL.txt").read_text()
            copyright_line, terms = text.split("\n", 1)
            self.assertIn(copyright_line, notices)
            self.assertIn(terms, notices)

    def test_build_player_from_study_and_independent_graph(self):
        first = offline.ROOT / "projects/finger-pluck"
        second = offline.ROOT / "projects/fsd-bark-100032"
        graph = json.loads((second / "sound.graph.json").read_bytes())
        del graph["meta"]
        graph["meta"] = {"notice": "Text </script><script> is a credit."}
        with tempfile.TemporaryDirectory() as directory:
            saved = Path(directory) / "bark.graph.json"
            saved.write_text(json.dumps(graph))
            page = offline.player([first / "project.json", saved]).decode()
        self.assertEqual(page.count("</script>"), 2)
        self.assertNotIn("fetch(", page)
        self.assertNotIn("readPCM(", page)
        items = json.loads(page.split('id="documents">', 1)[1].split("</script>", 1)[0])
        self.assertEqual([item["slug"] for item in items], ["finger-pluck", "bark"])
        self.assertEqual(items[0]["graph"], json.loads((first / "sound.graph.json").read_bytes()))
        self.assertEqual(items[1]["graph"], graph)
        self.assertIn(b'id="documents">[]</script>', offline.template())

    def test_validate_before_writing(self):
        with self.assertRaises(ValueError):
            offline.player([])
        with tempfile.TemporaryDirectory() as directory:
            saved = Path(directory) / "invalid.graph.json"
            saved.write_text('{"version": "1.2.0", "nodes": []}')
            with self.assertRaises(ValueError):
                offline.player([saved])
            saved.write_bytes(b"x"*(2*1024*1024+1))
            with self.assertRaisesRegex(ValueError, "2 MB"):
                offline.player([saved])
