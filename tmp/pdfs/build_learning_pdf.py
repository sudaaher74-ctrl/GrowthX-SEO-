from pathlib import Path
import re
from xml.sax.saxutils import escape
import textwrap
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, Table, TableStyle, Preformatted, KeepTogether

ROOT = Path('/Users/milquu/Documents/Coding Projects/AI Seo')
SRC = ROOT / 'docs/learning/codebase-learning-guide.md'
OUT = ROOT / 'output/pdf/growthx-ai-seo-codebase-learning-guide.pdf'
text = SRC.read_text()
lines = text.splitlines()

navy = colors.HexColor('#15243A')
blue = colors.HexColor('#2363A6')
cyan = colors.HexColor('#EAF4FB')
light = colors.HexColor('#F3F6F9')
mid = colors.HexColor('#526174')
rule = colors.HexColor('#D9E1E8')

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name='CoverTitle', parent=styles['Title'], fontName='Helvetica-Bold', fontSize=29, leading=34, textColor=navy, alignment=TA_LEFT, spaceAfter=12))
styles.add(ParagraphStyle(name='CoverSub', parent=styles['Normal'], fontName='Helvetica', fontSize=12, leading=18, textColor=mid, spaceAfter=12))
styles.add(ParagraphStyle(name='H1x', parent=styles['Heading1'], fontName='Helvetica-Bold', fontSize=20, leading=25, textColor=navy, spaceBefore=14, spaceAfter=9, keepWithNext=True))
styles.add(ParagraphStyle(name='H2x', parent=styles['Heading2'], fontName='Helvetica-Bold', fontSize=14, leading=18, textColor=blue, spaceBefore=11, spaceAfter=6, keepWithNext=True))
styles.add(ParagraphStyle(name='H3x', parent=styles['Heading3'], fontName='Helvetica-Bold', fontSize=11, leading=14, textColor=navy, spaceBefore=8, spaceAfter=4, keepWithNext=True))
styles.add(ParagraphStyle(name='Bodyx', parent=styles['BodyText'], fontName='Helvetica', fontSize=9.2, leading=13.5, textColor=colors.HexColor('#243246'), spaceAfter=6))
styles.add(ParagraphStyle(name='Smallx', parent=styles['BodyText'], fontName='Helvetica', fontSize=8, leading=10, textColor=mid))
styles.add(ParagraphStyle(name='Bulletx', parent=styles['BodyText'], fontName='Helvetica', fontSize=9, leading=12.5, leftIndent=14, firstLineIndent=-9, bulletIndent=2, spaceAfter=3, textColor=colors.HexColor('#243246')))
styles.add(ParagraphStyle(name='Codex', fontName='Courier', fontSize=7.1, leading=9, backColor=light, borderColor=rule, borderWidth=.5, borderPadding=7, leftIndent=5, rightIndent=5, spaceBefore=4, spaceAfter=8))
styles.add(ParagraphStyle(name='TableHeadx', fontName='Helvetica-Bold', fontSize=8, leading=10, textColor=colors.white))
styles.add(ParagraphStyle(name='TableCellx', fontName='Helvetica', fontSize=7.6, leading=10, textColor=colors.HexColor('#243246')))
styles.add(ParagraphStyle(name='Calloutx', fontName='Helvetica-Bold', fontSize=10, leading=14, textColor=navy, backColor=cyan, borderColor=blue, borderWidth=0, borderPadding=10, spaceBefore=8, spaceAfter=10))

# Light markdown inline formatter, preserving readable code emphasis.
def inline(s):
    s = escape(s)
    s = re.sub(r'`([^`]+)`', r'<font name="Courier" color="#175A80">\1</font>', s)
    s = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', s)
    s = re.sub(r'\*(.+?)\*', r'<i>\1</i>', s)
    s = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', r'<font color="#2363A6"><u>\1</u></font>', s)
    return s

def split_table_row(s):
    return [x.strip() for x in s.strip().strip('|').split('|')]

story=[]
# Cover first
story.append(Spacer(1, 24*mm))
story.append(Paragraph('GROWTHX AI SEO', ParagraphStyle('eyebrow', parent=styles['Smallx'], fontName='Helvetica-Bold', textColor=blue, fontSize=10, leading=13, spaceAfter=10)))
story.append(Paragraph('Reigel Complete Coding Course', styles['CoverTitle']))
story.append(Paragraph('A full beginner-to-advanced course using real Reigel code', styles['CoverSub']))
story.append(Spacer(1, 8*mm))
story.append(Paragraph('Learn programming foundations, TypeScript, React, Next.js 16, backend APIs, PostgreSQL, Prisma, Redis, BullMQ, and crawler engineering step by step, using Reigel as the running real-world example.', styles['Bodyx']))
story.append(Spacer(1, 8*mm))
story.append(Paragraph('What you will learn', styles['H2x']))
for s in ['Programming basics: variables, conditions, loops, functions, arrays, objects, and errors', 'TypeScript, React, Next.js, NestJS, PostgreSQL, Prisma, Redis, and BullMQ', 'Crawler discovery, URL frontier, fetch/render, extraction, findings, and coverage', 'Worked examples, Reigel source paths, exercises, practice projects, and a 12-week plan']:
    story.append(Paragraph(s, styles['Bulletx'], bulletText='•'))
story.append(Spacer(1, 10*mm))
story.append(Paragraph('Repository: GrowthX AI SEO monorepo  |  Source guide: docs/learning/codebase-learning-guide.md', styles['Smallx']))
story.append(PageBreak())

# Skip original title and parse remaining markdown, rendering mermaid as polished text flow.
i=1
while i < len(lines):
    line=lines[i]
    if not line.strip(): i+=1; continue
    if line.startswith('# '):
        story.append(Paragraph(inline(line[2:]), styles['H1x'])); i+=1; continue
    if line.startswith('## '):
        story.append(Paragraph(inline(line[3:]), styles['H1x'])); i+=1; continue
    if line.startswith('### '):
        story.append(Paragraph(inline(line[4:]), styles['H2x'])); i+=1; continue
    if line.startswith('#### '):
        story.append(Paragraph(inline(line[5:]), styles['H3x'])); i+=1; continue
    if line.startswith('```'):
        lang=line[3:].strip(); i+=1; code=[]
        while i < len(lines) and not lines[i].startswith('```'):
            code.append(lines[i]); i+=1
        i+=1
        if lang == 'mermaid':
            # Render diagrams as concise, readable flow blocks rather than source syntax.
            raw='\n'.join(code)
            if 'sequenceDiagram' in raw:
                flow='DASHBOARD  →  API + authorization  →  PostgreSQL job\n        →  Redis/BullMQ  →  crawler worker\n        →  discover URLs  →  fetch / render  →  extract evidence\n        →  persist pages + findings  →  summary returns to dashboard'
            else:
                flow='User → Next.js dashboard → NestJS API → PostgreSQL / Redis\n                         Redis → worker → customer website\n                         worker → evidence in PostgreSQL → API → dashboard'
            story.append(Paragraph(escape(flow).replace('\n','<br/>'), styles['Codex']))
        else:
            code_text='\n'.join(code)
            # Keep code blocks ASCII-safe and wrap long source lines for A4.
            code_text=code_text.replace('→','->').replace('–','-').replace('—','-').replace('“','"').replace('”','"').replace('’',"'")
            wrapped=[]
            for source_line in code_text.splitlines():
                indent=len(source_line)-len(source_line.lstrip(' '))
                pieces=textwrap.wrap(source_line, width=82, subsequent_indent=' '*min(indent+2,16), break_long_words=True, break_on_hyphens=False)
                wrapped.extend(pieces or [''])
            story.append(Preformatted('\n'.join(wrapped), styles['Codex']))
        continue
    if line.startswith('|'):
        rows=[]
        while i < len(lines) and lines[i].startswith('|'):
            cells=split_table_row(lines[i])
            if not all(re.fullmatch(r':?-{3,}:?',c or '-') for c in cells):
                rows.append(cells)
            i+=1
        if rows:
            n=max(map(len,rows)); data=[]
            for ri,row in enumerate(rows):
                row=row+['']*(n-len(row))
                data.append([Paragraph(inline(c), styles['TableHeadx'] if ri==0 else styles['TableCellx']) for c in row])
            avail=A4[0]-36*mm
            # Slightly favor first column, evenly split remaining columns.
            if n==2: widths=[avail*.30,avail*.70]
            elif n==3: widths=[avail*.20,avail*.27,avail*.53]
            else: widths=[avail/n]*n
            tbl=Table(data, colWidths=widths, repeatRows=1, hAlign='LEFT')
            tbl.setStyle(TableStyle([
                ('BACKGROUND',(0,0),(-1,0),navy),('TEXTCOLOR',(0,0),(-1,0),colors.white),
                ('BACKGROUND',(0,1),(-1,-1),colors.white),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,light]),
                ('GRID',(0,0),(-1,-1),.35,rule),('VALIGN',(0,0),(-1,-1),'TOP'),
                ('LEFTPADDING',(0,0),(-1,-1),6),('RIGHTPADDING',(0,0),(-1,-1),6),
                ('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5),
            ]))
            story.extend([Spacer(1,3),tbl,Spacer(1,7)])
        continue
    if line.startswith('- '):
        para = Paragraph(inline(line[2:]), styles['Bulletx'], bulletText='•')
        if line.startswith('- ['):
            story.append(KeepTogether([para]))
        else:
            story.append(para)
        i+=1; continue
    if re.match(r'^\d+\. ',line):
        m=re.match(r'^(\d+)\. (.*)',line)
        story.append(Paragraph(inline(m.group(2)), styles['Bulletx'], bulletText=m.group(1)+'.')); i+=1; continue
    if line.startswith('> '):
        story.append(Paragraph(inline(line[2:]), styles['Calloutx'])); i+=1; continue
    # Merge wrapped Markdown paragraphs.
    para=[line.strip()]; i+=1
    while i < len(lines) and lines[i].strip() and not lines[i].startswith(('#','```','|','- ','> ')) and not re.match(r'^\d+\. ',lines[i]):
        para.append(lines[i].strip()); i+=1
    story.append(Paragraph(inline(' '.join(para)), styles['Bodyx']))


def header_footer(canvas, doc):
    canvas.saveState()
    w,h=A4
    if doc.page > 1:
        canvas.setStrokeColor(rule); canvas.setLineWidth(.5)
        canvas.line(18*mm,h-13*mm,w-18*mm,h-13*mm)
        canvas.setFont('Helvetica-Bold',7.5); canvas.setFillColor(navy)
        canvas.drawString(18*mm,h-10*mm,'GROWTHX AI SEO  /  CODEBASE LEARNING GUIDE')
        canvas.setStrokeColor(rule); canvas.line(18*mm,13*mm,w-18*mm,13*mm)
        canvas.setFont('Helvetica',7.5); canvas.setFillColor(mid)
        canvas.drawString(18*mm,8*mm,'Learn the system by following evidence through the code')
        canvas.drawRightString(w-18*mm,8*mm,str(doc.page))
    canvas.restoreState()

OUT.parent.mkdir(parents=True, exist_ok=True)
doc=SimpleDocTemplate(str(OUT),pagesize=A4,rightMargin=18*mm,leftMargin=18*mm,topMargin=19*mm,bottomMargin=19*mm,title='Reigel Complete Coding Course',author='GrowthX AI SEO')
doc.build(story,onFirstPage=header_footer,onLaterPages=header_footer)
print(OUT)
