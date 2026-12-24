import sys, re, math, qrcode
sys.path.insert(0, '/home/claude')
import gen_sign as G   # the phone sign's drawing code (blossoms, phone, steps)

F = '/tmp/fonts'
def ff(fam, path, w, rng):
    return f"@font-face{{font-family:'{fam}';src:url('file://{F}/{path}') format('woff2');font-weight:{w};unicode-range:{rng};}}"
HEB = 'U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F'
LAT = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
fonts = ''.join([
  ff('Frank Ruhl Libre', f'frank-ruhl-libre/files/frank-ruhl-libre-{s}-{w}-normal.woff2', w, r) for w in (500, 700, 900) for s, r in (('hebrew', HEB), ('latin', LAT))
] + [ff('Assistant', f'assistant/files/assistant-{s}-{w}-normal.woff2', w, r) for w in (400, 500, 600, 700, 800) for s, r in (('hebrew', HEB), ('latin', LAT))]
  + [ff('Bellefair', 'bellefair/files/bellefair-latin-400-normal.woff2', 400, LAT), ff('Playfair Display', 'bellefair/files/bellefair-latin-400-normal.woff2', 400, LAT)])

def page(title, body):
    return f'''<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>{title}</title>
<style>{fonts}
@page {{ size: 148mm 210mm; margin: 0; }}
html, body {{ margin: 0; padding: 0; background: {G.PAPER}; }}
</style></head><body>{body}</body></html>'''

def strip_dc(src):
    m = re.search(r'</helmet>\s*(.*?)\s*</x-dc>', src, re.S)
    return m.group(1)

ART_A = ('<img src="file:///home/claude/art/branch-corner.png" alt="" style="position: absolute; top: 0; right: 0; width: 190px">'
         '<img src="file:///home/claude/art/cloud-sprig.png" alt="" style="position: absolute; bottom: 0; left: 0; width: 270px; opacity: .88">')
ART_B = ('<img src="file:///home/claude/art/branch-corner.png" alt="" style="position: absolute; top: 0; left: 0; width: 190px; transform: scaleX(-1)">'
         '<img src="file:///home/claude/art/cloud-sprig.png" alt="" style="position: absolute; bottom: 0; right: 0; width: 270px; opacity: .88; transform: scaleX(-1)">')
def swap_art(body, art):
    return re.sub(r'<svg aria-hidden="true" width="559" height="794".*?</svg>', art, body, count=1, flags=re.S)
front = swap_art(strip_dc(open('/home/claude/phone-sign/project/Main.dc.html', encoding='utf-8').read()), ART_A)
back = swap_art(strip_dc(open('/home/claude/phone-sign/project/Back.dc.html', encoding='utf-8').read()), ART_B)
open('/home/claude/print/phone-a.html', 'w', encoding='utf-8').write(page('שלט טלפון צד א', front))


# ---- the QR sign for the tables -------------------------------------------------
URL = 'https://noam1368.github.io/wedding/'
q = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_Q, border=0)
q.add_data(URL); q.make(fit=True)
mtx = q.get_matrix(); n = len(mtx)
cells = ''.join(f'<rect x="{x}" y="{y}" width="1.02" height="1.02"/>' for y, row in enumerate(mtx) for x, v in enumerate(row) if v)
qr_svg = f'<svg role="img" aria-label="קוד QR למערכת החתונה" width="200" height="200" viewBox="0 0 {n} {n}" shape-rendering="crispEdges"><g fill="#231c18">{cells}</g></svg>'

# side B: instead of the sound wave and "תודה!", a QR to the system (the content moves up a little to make room)
import re as _re
back = _re.sub(r'<div style="margin-top: 24px"><svg aria-hidden="true" width="370" height="60".*?</svg></div>\s*<p style="margin: 16px 0 0; font: 900 36px/1.1 \'Frank Ruhl Libre\', serif; color: #b4543f">תודה!</p>',
  '<p style="margin: 18px 0 0; font: 700 19px/1.35 Assistant, sans-serif; color: #b4543f; text-wrap: balance">רוצים לראות עוד הפתעות מגניבות שהכנו לכם?</p>'
  '<div style="margin-top: 10px; background: #fffdf9; border: 1.5px solid #ead9cf; border-radius: 16px; padding: 10px; box-shadow: 0 2px 10px rgba(90,60,40,.08); line-height: 0">' + qr_svg.replace('width="200" height="200"', 'width="118" height="118"') + '</div>',
  back, count=1, flags=_re.S)
assert 'תודה!' not in back and 'רוצים לראות' in back
back = back.replace('padding: 64px 56px 0;', 'padding: 44px 56px 0;', 1)
back = back.replace("font: 900 56px/1.05 'Frank Ruhl Libre'", "font: 900 50px/1.05 'Frank Ruhl Libre'", 1)
back = back.replace('<div style="margin-top: 20px"><svg role="img" aria-label="טלפון וינטג׳ עם חוגה" width="170" height="144"', '<div style="margin-top: 14px"><svg role="img" aria-label="טלפון וינטג׳ עם חוגה" width="140" height="119"', 1)
back = back.replace('<div style="margin-top: 20px"><ol ', '<div style="margin-top: 16px"><ol ', 1)
back = back.replace('<div style="margin-top: 8px"><div dir="ltr" style="font: 800 17px/1 Assistant', '<div style="margin-top: 14px"><div dir="ltr" style="font: 800 17px/1 Assistant', 1)
open('/home/claude/print/phone-b.html', 'w', encoding='utf-8').write(page('שלט טלפון צד ב', back))

ICONS = {
 'cam': '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.6"/>',
 'mag': '<path d="M5 3h4.5v8.5a2.5 2.5 0 0 0 5 0V3H19v8.5a7 7 0 0 1-14 0z"/><path d="M5 7.5h4.5M14.5 7.5H19"/>',
 'mus': '<path d="M9 18V5.5L20 3v12.5"/><circle cx="6.5" cy="18" r="2.7"/><circle cx="17.5" cy="15.5" r="2.7"/>',
 'book': '<path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5z"/><path d="M12 6.5v13"/>',
 'gift': '<rect x="4" y="11" width="16" height="9" rx="1"/><rect x="3" y="7" width="18" height="4" rx="1"/><path d="M12 7v13M12 7C10.5 3.5 6.5 3.8 7.5 6.3 8 7 12 7 12 7zm0 0c1.5-3.5 5.5-3.2 4.5-.7C16 7 12 7 12 7z"/>',
}
def feat(icon, text):
    return f'''<div style="display: flex; align-items: center; gap: 9px">
<span style="flex: none; width: 34px; height: 34px; border-radius: 50%; background: #f7e3dd; display: grid; place-items: center">
<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="{G.CORAL_T}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">{ICONS[icon]}</svg></span>
<span style="font: 700 16px/1.2 Assistant, sans-serif; color: {G.DARK}; white-space: nowrap">{text}</span></div>'''

ART = '<img src="file:///home/claude/art/branch-corner.png" alt="" style="position: absolute; top: 0; right: 0; width: 196px">' + \
      '<img src="file:///home/claude/art/cloud-sprig.png" alt="" style="position: absolute; bottom: 0; left: 0; width: 300px; opacity: .9">'
def feat2(icon, text):
    return f'''<div style="display: flex; flex-direction: column; align-items: center; gap: 5px; width: 84px">
<span style="width: 38px; height: 38px; border-radius: 50%; background: #f7e3dd; display: grid; place-items: center">
<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="{G.CORAL_T}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">{ICONS[icon]}</svg></span>
<span style="font: 700 13.5px/1.15 Assistant, sans-serif; color: {G.DARK}; text-align: center">{text}</span></div>'''
qr_body = f'''<div dir="rtl" style="width: 559px; height: 794px; position: relative; overflow: hidden; background: {G.PAPER}; box-sizing: border-box">
{ART}
<div style="position: relative; height: 100%; box-sizing: border-box; padding: 66px 56px 0; display: flex; flex-direction: column; align-items: center; text-align: center">
{G.names(25)}
<div style="font: 700 14px/1 Assistant, sans-serif; color: {G.CORAL_T}; letter-spacing: .08em; margin-top: 9px" dir="ltr">27.12.26</div>
<div style="margin-top: 20px">{G.divider(190)}</div>
<h1 style="margin: 14px 0 0; font: 900 48px/1.05 'Frank Ruhl Libre', serif; color: #171311">סרקו אותי</h1>
<p style="margin: 8px 0 0; font: 600 19px/1.35 Assistant, sans-serif; color: {G.CORAL_T}">שתפו, בקשו, ברכו – הכול כאן</p>
<div style="margin-top: 18px; background: #fffdf9; border: 1.5px solid #ead9cf; border-radius: 20px; padding: 16px; box-shadow: 0 2px 10px rgba(90,60,40,.08)">{qr_svg}</div>
<p style="margin: 10px 0 0; font: 500 14px/1.3 Assistant, sans-serif; color: #5a4c44">פותחים את המצלמה בטלפון ומכוונים לקוד</p>
<div style="margin-top: 22px; display: grid; grid-template-columns: auto auto; justify-content: center; gap: 14px 30px; width: 480px; text-align: right">
{feat('cam', 'העלו תמונות לאלבום')}{feat('mag', 'הדפיסו מגנט משלכם')}{feat('mus', 'בקשו שיר מה-DJ')}{feat('book', 'השאירו לנו מילים מהלב <svg aria-label="לב" role="img" width="17" height="15" viewBox="0 0 24 21" style="vertical-align: -2px; margin-right: 3px"><path d="M12 21s-9-5.6-11.3-11A6 6 0 0 1 12 3.6 6 6 0 0 1 23.3 10C21 15.4 12 21 12 21z" fill="#d93a3a"/></svg>')}
</div>
</div></div>'''
open('/home/claude/print/qr.html', 'w', encoding='utf-8').write(page('שלט QR לשולחנות', qr_body))
print('qr modules', n)

GOLD = '#c39a62'; PURPLE = '#6236d8'
gq = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_Q, border=0)
gq.add_data('https://gift4event.com/noam-and-moriel-WYFU'); gq.make(fit=True)
gm = gq.get_matrix(); gn = len(gm)
gcells = ''.join(f'<rect x="{x}" y="{y}" width="1.02" height="1.02"/>' for y, row in enumerate(gm) for x, v in enumerate(row) if v)
gqr = f'<svg role="img" aria-label="קוד QR לשליחת מתנה" width="236" height="236" viewBox="0 0 {gn} {gn}" shape-rendering="crispEdges"><g fill="#231c18">{gcells}</g></svg>'
HEART = f'<svg aria-hidden="true" width="17" height="15" viewBox="0 0 24 21"><path d="M12 21s-9-5.6-11.3-11A6 6 0 0 1 12 3.6 6 6 0 0 1 23.3 10C21 15.4 12 21 12 21z" fill="{GOLD}"/></svg>'
def gdiv():
    return f"""<div aria-hidden="true" style="display: flex; align-items: center; gap: 12px; width: 280px">
<div style="flex: 1; height: 1.5px; background: #e2cfb1"></div>{HEART}<div style="flex: 1; height: 1.5px; background: #e2cfb1"></div></div>"""
gift_body = f"""<div dir="rtl" style="width: 559px; height: 794px; position: relative; overflow: hidden; background: {G.PAPER}; box-sizing: border-box">
<div style="position: absolute; inset: 22px; border: 1.5px solid #e2cfb1; border-radius: 26px"></div>
<div style="position: absolute; inset: 29px; border: 1px solid #ecdcc4; border-radius: 20px"></div>
<img src="file:///home/claude/art/branch-corner.png" alt="" style="position: absolute; top: 0; right: 0; width: 196px">
<img src="file:///home/claude/art/cloud-sprig.png" alt="" style="position: absolute; bottom: -6px; left: -40px; width: 210px; opacity: .9">
<div style="position: relative; height: 100%; box-sizing: border-box; padding: 58px 56px 0; display: flex; flex-direction: column; align-items: center; text-align: center">
<img src="file:///home/claude/art/rings.png" alt="" style="width: 150px; filter: drop-shadow(0 4px 6px rgba(120,80,30,.18))">
<p style="margin: 18px 0 0; font: 700 18px/1 Assistant, sans-serif; color: #7a6a5e">החתונה של</p>
<h1 style="margin: 10px 0 0; font: 900 54px/1.05 'Frank Ruhl Libre', serif; color: #1d1714">נועם ומוריאל</h1>
<div style="margin-top: 20px">{gdiv()}</div>
<h2 style="margin: 22px 0 0; font: 800 31px/1.1 Assistant, sans-serif; color: #1d1714">סרקו לשליחת מתנה</h2>
<div style="margin-top: 22px; background: #fffdf9; border: 1.5px solid #e2cfb1; border-radius: 22px; padding: 16px; box-shadow: 0 2px 10px rgba(90,60,40,.08)">{gqr}</div>
<div style="margin-top: 24px; padding: 10px 28px; border-radius: 999px; background: #f1ecfc; border: 1px solid #d9cdf7; font: 700 17px/1 Assistant, sans-serif; color: #5429c9">שליחת מתנה ללא עמלות</div>
<div style="margin-top: 20px; width: 320px; height: 1px; background: #e6dccf"></div>
<div dir="ltr" style="margin-top: 14px; display: flex; align-items: center; gap: 12px">
<img src="file:///home/claude/art/g4e-slogan.png" alt="עמלות? לא בשמחות!" style="height: 15px">
<span style="width: 3px; height: 3px; border-radius: 50%; background: {GOLD}"></span>
<img src="file:///home/claude/art/g4e-logo.png" alt="Gift4Event" style="height: 19px">
</div>
</div></div>"""
open('/home/claude/print/gift.html', 'w', encoding='utf-8').write(page('שלט מתנה', gift_body))
