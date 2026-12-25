# ربط التخزين السحابي الدائم على InfinityFree

تم إلغاء Firebase بالكامل، وتجهيز منصة **موجة صوت** لتخزين جميع الملفات الصوتية والفيديوهات والصور والمستندات وبيانات المكتبة وذاكرة الذكاء الاصطناعي بشكل دائم على حساب **InfinityFree**.

## الطريقة الموصى بها (الخطة المجانية — PHP Bridge API)
خطة InfinityFree المجانية **تمنع الاتصال الخارجي المباشر بـ MySQL (منفذ 3306)**، لذلك الطريقة الصحيحة والمضمونة هي رفع ملف الجسر `api.php` داخل استضافتك على InfinityFree:

1. ادخل إلى **phpMyAdmin** في حساب InfinityFree واستورد ملف `schema.sql` (أو اتركه ليُنشئ الجداول تلقائياً عند أول اتصال).
2. ارفع ملف `api.php` داخل مجلد `htdocs` في استضافة InfinityFree.
3. أنشئ ملف `config.php` بجانب `api.php` بالمحتوى التالي:
   ```php
   <?php
   define('DB_HOST', 'sqlXXX.infinityfree.com');
   define('DB_PORT', 3306);
   define('DB_NAME', 'if0_XXXXXXXX_dbname');
   define('DB_USER', 'if0_XXXXXXXX');
   define('DB_PASS', 'YOUR_DATABASE_PASSWORD');
   define('BRIDGE_SECRET', 'YOUR_STRONG_SECRET_MIN_16_CHARS');
   ```
4. اضبط المتغيرين في لوحة الأسرار/البيئة (Secrets):
   - `INFINITYFREE_BRIDGE_URL` = رابط ملف `api.php` (مثال: `https://yourdomain.com/api.php`)
   - `INFINITYFREE_BRIDGE_SECRET` = نفس قيمة `BRIDGE_SECRET`

## الطريقة البديلة (الاتصال المباشر بـ MySQL — للخطط المدفوعة أو الاستضافات الداعمة لـ Remote MySQL)
اضبط المتغيرات التالية في لوحة الأسرار/البيئة:
- `INFINITYFREE_DB_HOST`
- `INFINITYFREE_DB_PORT` (الافتراضي `3306`)
- `INFINITYFREE_DB_NAME`
- `INFINITYFREE_DB_USER`
- `INFINITYFREE_DB_PASSWORD`

## حفظ ملفات الوسائط الكبيرة عبر FTP (اختياري)
- `INFINITYFREE_FTP_HOST` (مثال: `ftpupload.net`)
- `INFINITYFREE_FTP_PORT` (`21`)
- `INFINITYFREE_FTP_USER`
- `INFINITYFREE_FTP_PASSWORD`
- `INFINITYFREE_FTP_DIR` (`/htdocs/uploads`)

## ملاحظات تقنية مهمة لخطة InfinityFree المجانية
- الحد الأقصى لحجم الملف الواحد على الخطة المجانية غالباً **10 ميجابايت**.
- قد تُفعّل بعض النطاقات المجانية حماية ضد البوتات (JavaScript Challenge)، وإذا حدث ذلك مع الخادم يُنصح باستخدام دومين مخصص مربوط بـ Cloudflare أو الترقية لخطة تدعم الاتصال البرمجي المباشر وRemote MySQL.
