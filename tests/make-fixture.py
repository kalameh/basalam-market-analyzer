# -*- coding: utf-8 -*-
"""Generates tests/fixture.html — a NEUTRAL Basalam-like listing fixture.

All product and booth names are invented («غرفه نمونه» etc.). Special
characters are written with explicit escapes so the test data is exact:
  - U+066C (٬) thousands separator inside prices
  - U+066B (٫) Arabic decimal separator inside the 4.8 rating
"""
import os

FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹'
TH = '٬'   # thousands separator
DEC = '٫'  # Arabic decimal separator


def fa_num(n):
    """2450000 -> '۲٬۴۵۰٬۰۰۰'"""
    s = f'{n:,}'.replace(',', TH)
    return ''.join(FA_DIGITS[int(c)] if c.isdigit() else c for c in s)


def fa_rating(whole, frac):
    return FA_DIGITS[whole] + DEC + FA_DIGITS[frac]


CARDS = [
    # (id, title, vendor, extra_html, expected notes)
    (201,
     'روغن موتور نمونه ۱۰W-۴۰ حجم ۴ لیتر',
     'غرفه نمونه',
     f'<span class="rate">{fa_rating(4, 8)}</span>'
     f'<div class="price">{fa_num(2450000)} تومان</div>'),
    (202,
     'روغن موتور آوا ۵W-۳۰ حجم ۴ لیتر',
     'غرفه آوا',
     f'<div class="old-price">{fa_num(3200000)} تومان</div>'
     f'<div class="badge">٪۱۰ تخفیف</div>'
     f'<div class="price">{fa_num(2880000)} تومان</div>'
     f'<div class="ship">ارسال رایگان</div>'),
    (203,
     'روغن موتور نمونه مدل شهری ۲۰W-۵۰',
     'غرفه نمونه',
     f'<span class="rate">۴.۵</span>'
     f'<div class="price">{fa_num(4750000)} تومان</div>'
     f'<div class="installment">هر قسط {fa_num(1187500)} تومان</div>'),
    (204,
     'روغن &lt;b&gt;موتور&lt;/b&gt; نمونه ویژه',
     'غرفه آوا',
     f'<div class="price">{fa_num(950000)} تومان</div>'),
    (205,
     'روغن موتور نمونه توربو ۵W-۴۰',
     'غرفه مهر',
     f'<div class="price">{fa_num(1650000)} تومان</div>'),
    (206,
     'عسل طبیعی کوهستان ۵۰۰ گرمی',
     'غرفه مهر',
     f'<div class="price">{fa_num(680000)} تومان</div>'),
    (207,
     'روغن موتور نمونه اقتصادی ۱۰W-۴۰',
     'غرفه آوا',
     f'<div class="price">{fa_num(1120000)} تومان</div>'),
    (208,
     'شامپو خودرو نمونه ۵۰۰ میلی‌لیتری',
     'غرفه مهر',
     f'<div class="price">{fa_num(240000)} تومان</div>'),
]

parts = ['<!DOCTYPE html>',
         '<html lang="fa" dir="rtl">',
         '<head><meta charset="UTF-8"><title>نتایج جست‌وجو — فیکسچر تست</title></head>',
         '<body>',
         '<div id="results">']
for pid, title, vendor, extra in CARDS:
    parts.append(
        f'<div class="card">'
        f'<a class="p-link" href="https://basalam.com/product/{pid}">'
        f'<h3 class="p-title">{title}</h3></a>'
        f'<div class="meta"><a href="https://basalam.com/vendor/v{pid}">{vendor}</a></div>'
        f'{extra}'
        f'</div>')
parts += ['</div>', '</body>', '</html>']

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixture.html')
with open(out, 'w', encoding='utf-8') as f:
    f.write('\n'.join(parts))
print('fixture written:', out)
