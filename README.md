# نظام إدارة المدرسة

مشروع ويب عربي RTL لإدارة مدرسة حقيقية باستخدام HTML وCSS وJavaScript وSupabase/PostgreSQL.

## إعداد Supabase

1. أنشئ مشروعاً جديداً من لوحة Supabase.
2. افتح SQL Editor وأنشئ قاعدة البيانات بتشغيل ملف `database.sql` كاملاً.
3. من Project Settings > API انسخ:
   - Project URL
   - anon/public key
4. افتح `config.js` وضع القيم في `window.SUPABASE_CONFIG`. لا تستخدم service_role أو service role key في المتصفح.
5. من Authentication > Users أنشئ حساب المدير الأول.
6. بعد إنشاء الحساب، نفذ في SQL Editor الأمر التالي مع استبدال البريد بالمدير الفعلي:

```sql
update public.profiles
set role = 'admin'
where email = 'admin@school.edu';
```

يسجّل المشغل التلقائي في `profiles` حساب المستخدم الجديد بدور `staff` افتراضياً. يمكن للمدير لاحقاً تغيير الدور من قسم المستخدمين والصلاحيات.

## تشغيل الموقع محلياً

من مجلد المشروع نفذ:

```bash
python3 -m http.server 8080
```

ثم افتح `http://localhost:8080`.

## النشر

يمكن رفع المجلد إلى GitHub Pages أو Netlify أو Cloudflare Pages أو أي استضافة ملفات ثابتة. تأكد أن القيم في `config.js` هي مفتاح anon العام فقط وأن سياسات RLS في قاعدة البيانات مفعلة.

## الأقسام المتاحة

- لوحة التحكم والإحصاءات
- الطلاب والتسجيل في الصفوف والشعب
- السنوات والصفوف والشعب
- المعلمين
- المواد
- الجداول الأسبوعية مع فحص تعارض المعلم والشعبة
- الحضور والغياب
- الامتحانات والدرجات
- التقارير والطباعة والتصدير إلى CSV
- المستخدمون والصلاحيات

لا يستخدم التطبيق بيانات تجريبية أو LocalStorage كبديل لقاعدة البيانات. يستخدم Supabase Authentication لحفظ جلسة تسجيل الدخول فقط.
