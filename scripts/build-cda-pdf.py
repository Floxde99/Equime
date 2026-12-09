"""Mise en page locale du dossier source, sans prétendre compléter son contenu."""

import html
import hashlib
import json
import re
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate, Frame, Image, PageBreak, PageTemplate, Paragraph,
    Preformatted, Spacer, KeepTogether, LongTable, TableStyle,
)
from reportlab.platypus.tableofcontents import TableOfContents
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "docs/dossier-projet-formation.md"
OUTPUT = ROOT / "output/pdf/equime-dossier-projet-cda.pdf"
OUTPUT.parent.mkdir(parents=True, exist_ok=True)

for name, file in [("Body", "arial.ttf"), ("BodyBold", "arialbd.ttf"),
                   ("BodyItalic", "ariali.ttf"), ("Code", "consola.ttf")]:
    pdfmetrics.registerFont(TTFont(name, str(Path("C:/Windows/Fonts") / file)))
pdfmetrics.registerFontFamily("Body", normal="Body", bold="BodyBold", italic="BodyItalic")
styles = getSampleStyleSheet()
styles.add(ParagraphStyle("Prose", fontName="Body", fontSize=10.8, leading=15.5,
                         spaceAfter=8, alignment=TA_LEFT, bulletFontName="Body",
                         bulletIndent=0, leftIndent=0))
styles.add(ParagraphStyle("ListItem", parent=styles["Prose"], leftIndent=12))
styles.add(ParagraphStyle("CoverTitle", fontName="BodyBold", fontSize=26, leading=32,
                         spaceAfter=20, textColor=colors.HexColor("#173c35")))
for level, size in [(1, 19), (2, 14), (3, 11.5)]:
    styles.add(ParagraphStyle(f"Section{level}", fontName="BodyBold", fontSize=size,
                             leading=size * 1.3, spaceBefore=16, spaceAfter=10,
                             keepWithNext=True, textColor=colors.HexColor("#173c35")))
styles.add(ParagraphStyle("SourceCode", fontName="Code", fontSize=8.2, leading=11,
                         spaceBefore=6, spaceAfter=12))
styles.add(ParagraphStyle("CaptionText", fontName="BodyItalic", fontSize=9, leading=12,
                         spaceBefore=6, spaceAfter=12))
styles.add(ParagraphStyle("TableCell", fontName="Body", fontSize=9.5, leading=13))
styles.add(ParagraphStyle("TableHeader", parent=styles["TableCell"], fontName="BodyBold",
                         textColor=colors.white))


def inline(text):
    text = text.replace("—", "-").replace("–", "-").replace("\u2011", "-")
    links = []

    def link(match):
        label, target = match.groups()
        if target.startswith("https://"):
            rendered = f'<link href="{html.escape(target, quote=True)}" color="#176255">{html.escape(label)}</link>'
        else:
            rendered = f'{html.escape(label)} <font size="8">({html.escape(target)})</font>'
        links.append(rendered)
        return f"LINKTOKEN{len(links) - 1}END"

    text = re.sub(r"\[([^]]+)\]\(([^)]+)\)", link, text)
    text = html.escape(text)
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"`([^`]+)`", r'<font name="Code" size="9">\1</font>', text)
    for i, value in enumerate(links):
        text = text.replace(f"LINKTOKEN{i}END", value)
    return text


class Dossier(BaseDocTemplate):
    body_start = None
    references_start = None

    def afterFlowable(self, flowable):
        if isinstance(flowable, Paragraph) and flowable.style.name.startswith("Section"):
            level = int(flowable.style.name[-1]) - 1
            text = flowable.getPlainText()
            if text in ("Sommaire", "Dossier de projet de formation"):
                return
            if level == 0 and text == "Introduction":
                self.body_start = self.page
            if level == 0 and text == "Pièces de référence du dépôt":
                self.references_start = self.page
            if level > 1:
                return
            key = "section-" + hashlib.sha256(text.encode()).hexdigest()[:16]
            self.canv.bookmarkPage(key)
            self.notify("TOCEntry", (level, text, self.page, key))


def footer(canvas, doc):
    if doc.page == 1:
        return
    canvas.saveState()
    canvas.setFont("Body", 8)
    canvas.setFillColor(colors.HexColor("#58625e"))
    canvas.drawString(22 * mm, 13 * mm, "Equi Me | Projet individuel de formation RI7")
    canvas.drawRightString(A4[0] - 22 * mm, 13 * mm, str(doc.page))
    canvas.restoreState()


doc = Dossier(str(OUTPUT), pagesize=A4, leftMargin=22 * mm, rightMargin=22 * mm,
              topMargin=20 * mm, bottomMargin=22 * mm,
              title="Equi Me Dossier de projet de formation", author="")
doc.addPageTemplates(PageTemplate(id="main", frames=[Frame(
    doc.leftMargin, doc.bottomMargin, doc.width, doc.height,
    leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)], onPage=footer))
story = [Spacer(1, 32 * mm), Paragraph("Equi Me", styles["CoverTitle"]),
         Paragraph("Dossier de projet de formation", styles["Section1"]),
         Paragraph("Concepteur développeur d'applications", styles["Prose"]),
         Spacer(1, 12 * mm), Paragraph("École RI7<br/>2 février au 18 décembre 2026", styles["Prose"]),
         Paragraph("Version de travail du 12 novembre 2026", styles["Prose"]),
         Paragraph("Projet individuel. Le candidat doit relire les réalisations, compléter son identité et sa session, et confirmer ses contributions personnelles avant édition finale.", styles["Prose"]),
         PageBreak(), Paragraph("Sommaire", styles["Section1"])]
toc = TableOfContents()
toc.levelStyles = [ParagraphStyle(f"TOC{i}", fontName="BodyBold" if i == 0 else "Body",
                                 fontSize=10, leading=12, leftIndent=i * 12, spaceBefore=2)
                   for i in range(2)]
story.extend([toc, PageBreak()])
story.append(Paragraph("Introduction", styles["Section1"]))
lines = SOURCE.read_text(encoding="utf-8").splitlines()
paragraph, table_rows, code = [], [], None


def flush():
    if paragraph:
        story.append(Paragraph(inline(" ".join(paragraph)), styles["Prose"]))
        paragraph.clear()


def flush_table():
    if not table_rows:
        return
    count = len(table_rows[0])
    if count < 2 or any(len(row) != count for row in table_rows):
        raise ValueError("Colonnes de tableau incohérentes")
    shares = [0.29] + [(1 - 0.29) / (count - 1)] * (count - 1)
    cells = [[Paragraph(inline(cell), styles["TableHeader" if i == 0 else "TableCell"])
              for cell in row] for i, row in enumerate(table_rows)]
    table = LongTable(cells, colWidths=[doc.width * share for share in shares],
                      repeatRows=1, spaceBefore=4, spaceAfter=11)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#173c35")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#eef3ef")]),
        ("LINEBELOW", (0, 1), (-1, -1), .35, colors.HexColor("#cdd8d0")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(table)
    table_rows.clear()


for line in lines[1:]:
    if code is None and line.startswith("|") and line.rstrip().endswith("|"):
        flush()
        row = [cell.strip() for cell in line.strip()[1:-1].split("|")]
        if not all(re.fullmatch(r":?-{3,}:?", cell) for cell in row):
            table_rows.append(row)
        continue
    flush_table()
    if line.startswith("```"):
        flush()
        if code is None:
            code = []
        else:
            block = Preformatted("\n".join(code), styles["SourceCode"],
                                 maxLineLength=92, splitChars=" ,.+-")
            story.append(KeepTogether([block]) if len(code) <= 35 else block)
            code = None
        continue
    if code is not None:
        code.append(line)
        continue
    picture = re.fullmatch(r"!\[([^]]*)\]\(([^)]+)\)", line.strip())
    if picture:
        flush()
        asset = (SOURCE.parent / picture[2]).resolve()
        if not asset.is_relative_to(ROOT):
            raise ValueError("Image hors dépôt")
        figure = Image(str(asset))
        scale = min(1, doc.width / figure.imageWidth, doc.height * .68 / figure.imageHeight)
        figure.drawWidth = figure.imageWidth * scale
        figure.drawHeight = figure.imageHeight * scale
        story.append(KeepTogether([figure, Paragraph(inline(picture[1]), styles["CaptionText"])]))
        continue
    heading = re.match(r"(#{2,4}) (.+)", line)
    if heading:
        flush()
        level = min(len(heading[1]) - 1, 3)
        if level == 1:
            story.append(PageBreak())
        story.append(Paragraph(inline(heading[2]), styles[f"Section{level}"]))
        continue
    if not line.strip():
        flush()
    elif line.startswith("- "):
        flush()
        story.append(Paragraph(inline(line[2:]), styles["ListItem"], bulletText="•"))
    else:
        paragraph.append(line)
flush()
flush_table()
doc.multiBuild(story)
reader = PdfReader(OUTPUT)
summary = {"source": str(SOURCE.relative_to(ROOT)), "pages": len(reader.pages),
           "body_start_page": doc.body_start,
           "references_start_page": doc.references_start,
           "body_pages_excluding_references": doc.references_start - doc.body_start,
           "status": "Version de travail à personnaliser"}
metadata = ROOT / "tmp/pdfs/equime-dossier-projet-cda.json"
metadata.parent.mkdir(parents=True, exist_ok=True)
metadata.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps(summary, ensure_ascii=False))
