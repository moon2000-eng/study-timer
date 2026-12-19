(function () {
  "use strict";

  const config = window.SUPABASE_CONFIG || {};
  const configured = Boolean(config.url && config.anonKey);
  let supabase = null;
  let profile = null;

  const $ = (selector, root = document) => root.querySelector(selector);
  const main = $("#mainContent");
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[ch]));
  const fmtDate = (value) => value ? new Intl.DateTimeFormat("ar", { dateStyle: "medium" }).format(new Date(value)) : "-";
  const roleNames = { admin: "مدير النظام", teacher: "معلم", staff: "موظف إداري" };

  const navItems = [
    ["dashboard", "⌂", "لوحة التحكم"],
    ["students", "👨‍🎓", "الطلاب"],
    ["classes", "▦", "الصفوف والشعب"],
    ["teachers", "👩‍🏫", "المعلمين"],
    ["subjects", "📚", "المواد"],
    ["timetable", "▦", "الجداول الدراسية"],
    ["attendance", "✓", "الحضور والغياب"],
    ["grades", "★", "الدرجات والنتائج"],
    ["reports", "▤", "التقارير"],
    ["users", "⚙", "المستخدمون والصلاحيات"]
  ];

  function toast(message, type = "success") {
    const el = document.createElement("div");
    el.className = "toast " + (type === "error" ? "error" : "");
    el.textContent = message;
    $("#toastContainer").appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  async function audit(action, tableName, recordId, details = {}) {
    if (!supabase || !profile) return;
    await supabase.from("audit_logs").insert({ profile_id: profile.id, action, table_name: tableName, record_id: recordId, details });
  }

  function openModal(title, html) {
    $("#modalTitle").textContent = title;
    $("#modalBody").innerHTML = html;
    $("#modal").classList.remove("hidden");
  }
  function closeModal() { $("#modal").classList.add("hidden"); }
  $("#modalClose").addEventListener("click", closeModal);
  $("#modal").addEventListener("click", (event) => { if (event.target.id === "modal") closeModal(); });

  function setupNav() {
    const allowed = profile.role === "admin"
      ? navItems
      : profile.role === "teacher"
        ? navItems.filter(([key]) => ["dashboard", "students", "attendance", "grades", "timetable", "reports"].includes(key))
        : navItems.filter(([key]) => ["dashboard", "students", "classes", "teachers", "subjects", "attendance", "timetable", "reports"].includes(key));
    $("#nav").innerHTML = allowed.map(([key, icon, label]) =>
      `<button data-page="${key}"><span>${icon}</span>${label}</button>`).join("");
  }

  function navigate(page) {
    document.querySelectorAll("#nav button").forEach((button) => button.classList.toggle("active", button.dataset.page === page));
    $("#pageTitle").textContent = navItems.find((item) => item[0] === page)?.[2] || "";
    $("#sidebar").classList.remove("open");
    const renderers = { dashboard, students, classes, teachers, subjects, timetable, attendance, grades, reports, users };
    (renderers[page] || dashboard)();
  }

  $("#nav").addEventListener("click", (event) => {
    const button = event.target.closest("[data-page]");
    if (button) navigate(button.dataset.page);
  });
  $("#menuBtn").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  $("#todayDate").textContent = new Intl.DateTimeFormat("ar", { weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(new Date());

  async function requireTable(table, options = {}) {
    let query = supabase.from(table).select(options.select || "*", options.extra || {});
    if (options.order) query = query.order(options.order.column, { ascending: options.order.ascending !== false });
    if (options.limit) query = query.limit(options.limit);
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  async function init() {
    if (!configured) {
      $("#loginScreen").innerHTML = `<div class="login-card"><div class="brand-mark">مدرسة</div><h1>ربط Supabase مطلوب</h1><p>افتح ملف <b>config.js</b> وأدخل رابط المشروع ومفتاح anon العام ثم أعد تحميل الصفحة.</p></div>`;
      return;
    }
    supabase = window.supabase.createClient(config.url, config.anonKey);
    $("#loginForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = event.currentTarget.querySelector("button");
      button.disabled = true;
      const { error } = await supabase.auth.signInWithPassword({
        email: $("#loginEmail").value.trim(),
        password: $("#loginPassword").value
      });
      button.disabled = false;
      if (error) toast(error.message, "error"); else await showApp();
    });
    $("#logoutBtn").addEventListener("click", async () => {
      await supabase.auth.signOut();
      profile = null;
      $("#app").classList.add("hidden");
      $("#loginScreen").classList.remove("hidden");
    });
    supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        $("#app").classList.add("hidden");
        $("#loginScreen").classList.remove("hidden");
      }
    });
    const { data: { session } } = await supabase.auth.getSession();
    if (session) await showApp();
  }

  async function showApp() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data, error } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
    if (error) { toast(error.message, "error"); return; }
    if (!data) { toast("لا يوجد ملف صلاحيات لهذا الحساب.", "error"); return; }
    profile = data;
    $("#loginScreen").classList.add("hidden");
    $("#app").classList.remove("hidden");
    $("#userName").textContent = profile.full_name;
    $("#userRole").textContent = roleNames[profile.role] || profile.role;
    $("#userAvatar").textContent = profile.full_name.charAt(0);
    setupNav();
    navigate("dashboard");
  }

  async function dashboard() {
    main.innerHTML = `<div class="stats-grid" id="statsGrid"><div class="empty">جارٍ تحميل الإحصاءات...</div></div><div class="dashboard-grid"><section class="panel"><div class="panel-head"><h2>الحضور اليومي</h2></div><div id="attendanceChart" class="chart"></div></section><section class="panel"><div class="panel-head"><h2>آخر العمليات</h2></div><div id="recentLogs"></div></section></div>`;
    try {
      const today = new Date().toISOString().slice(0, 10);
      const [students, teachers, grades, sections, attendance, logs] = await Promise.all([
        requireTable("students"), requireTable("teachers"), requireTable("school_grades"),
        requireTable("class_sections"), requireTable("attendance", { order: { column: "attendance_date", ascending: false }, limit: 500 }),
        requireTable("audit_logs", { select: "action,table_name,created_at", order: { column: "created_at", ascending: false }, limit: 8 })
      ]);
      const todayRecords = attendance.filter((row) => row.attendance_date === today);
      const present = todayRecords.filter((row) => row.status === "present" || row.status === "late").length;
      const absent = todayRecords.filter((row) => row.status === "absent" || row.status === "excused").length;
      const cards = [
        ["👨‍🎓", students.length, "إجمالي الطلاب"],
        ["👩‍🏫", teachers.length, "إجمالي المعلمين"],
        ["▦", sections.length, "الشعب الدراسية"],
        ["✓", present, "الحضور اليوم"]
      ];
      $("#statsGrid").innerHTML = cards.map(([icon, value, label]) => `<div class="stat-card"><div class="stat-icon">${icon}</div><div><strong>${value}</strong><span>${label}</span></div></div>`).join("");
      const max = Math.max(present, absent, 1);
      $("#attendanceChart").innerHTML = `<div class="bar-group"><div class="bar green" style="height:${present/max*100}%"></div><span>حاضر</span></div><div class="bar-group"><div class="bar red" style="height:${absent/max*100}%"></div><span>غائب</span></div>`;
      $("#recentLogs").innerHTML = logs.length ? `<table><tbody>${logs.map((row) => `<tr><td>${esc(row.action)}</td><td>${esc(row.table_name || "-")}</td><td>${fmtDate(row.created_at)}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">لا توجد عمليات مسجلة</div>`;
    } catch (error) { toast(error.message, "error"); $("#statsGrid").innerHTML = `<div class="empty">تعذر تحميل الإحصاءات</div>`; }
  }

  async function options(table, label = "name", order = "name") {
    try { return await requireTable(table, { order: { column: order, ascending: true } }); }
    catch (error) { toast(error.message, "error"); return []; }
  }
  function optionList(rows, valueKey = "id", labelKey = "name", selected = "") {
    return rows.map((row) => `<option value="${esc(row[valueKey])}" ${String(row[valueKey]) === String(selected) ? "selected" : ""}>${esc(row[labelKey])}</option>`).join("");
  }

  async function students() {
    main.innerHTML = `<section class="panel"><div class="panel-head"><h2>قائمة الطلاب</h2><button class="btn primary" id="addStudent">+ إضافة طالب</button></div><div class="toolbar"><input id="studentSearch" placeholder="بحث بالاسم أو الرقم المدرسي"><select id="studentStatusFilter"><option value="">كل الحالات</option><option value="active">مستمر</option><option value="transferred">منقول</option><option value="graduated">متخرج</option></select></div><div class="table-wrap"><table><thead><tr><th>الرقم المدرسي</th><th>الاسم</th><th>ولي الأمر</th><th>الهاتف</th><th>الحالة</th><th>الإجراءات</th></tr></thead><tbody id="studentRows"></tbody></table></div></section>`;
    let rows = [];
    async function load() {
      try { rows = await requireTable("students", { order: { column: "full_name", ascending: true } }); render(); }
      catch (error) { toast(error.message, "error"); }
    }
    function render() {
      const term = $("#studentSearch").value.trim().toLowerCase();
      const status = $("#studentStatusFilter").value;
      const filtered = rows.filter((row) => (!status || row.status === status) && (!term || row.full_name.toLowerCase().includes(term) || row.student_number.toLowerCase().includes(term)));
      $("#studentRows").innerHTML = filtered.length ? filtered.map((row) => `<tr><td>${esc(row.student_number)}</td><td>${esc(row.full_name)}</td><td>${esc(row.guardian_name || "-")}</td><td>${esc(row.guardian_phone || "-")}</td><td><span class="badge ${row.status === "active" ? "green" : row.status === "graduated" ? "red" : "orange"}">${({active:"مستمر",transferred:"منقول",graduated:"متخرج"})[row.status]}</span></td><td><div class="actions"><button class="btn" data-view="${row.id}">عرض</button><button class="btn" data-edit="${row.id}">تعديل</button><button class="btn danger" data-delete="${row.id}">حذف</button></div></td></tr>`).join("") : `<tr><td colspan="6"><div class="empty">لا توجد بيانات</div></td></tr>`;
    }
    $("#studentSearch").addEventListener("input", render);
    $("#studentStatusFilter").addEventListener("change", render);
    $("#addStudent").addEventListener("click", () => studentForm());
    $("#studentRows").addEventListener("click", (event) => {
      const view = event.target.dataset.view, edit = event.target.dataset.edit, del = event.target.dataset.delete;
      if (view) studentProfile(rows.find((row) => row.id === view));
      if (edit) studentForm(rows.find((row) => row.id === edit));
      if (del && confirm("هل تريد حذف هذا الطالب؟")) deleteRecord("students", del, "student_number", rows.find((row) => row.id === del)?.student_number, load);
    });
    await load();
  }

  async function grades() {
    main.innerHTML=`<section class="panel"><div class="panel-head"><h2>الدرجات والنتائج</h2><button class="btn primary" id="addAssessment">+ إضافة امتحان</button></div><div class="toolbar"><label>الشعبة<select id="gradeSection"></select></label><label>المادة<select id="gradeSubject"></select></label><label>حد النجاح (%)<input id="passingRate" type="number" min="1" max="100" value="50"></label></div><div class="table-wrap"><table><thead><tr><th>الطالب</th><th id="assessmentColumn">الامتحان / الدرجة</th><th>الإجراءات</th></tr></thead><tbody id="gradeRows"></tbody></table></div></section>`;
    const [sections,subjects]=await Promise.all([options("class_sections","name"),options("subjects","name")]);
    $("#gradeSection").innerHTML=`<option value="">اختر الشعبة</option>${optionList(sections,"id","name")}`;
    $("#gradeSubject").innerHTML=`<option value="">اختر المادة</option>${optionList(subjects,"id","name")}`;
    async function load(){
      const sectionId=$("#gradeSection").value,subjectId=$("#gradeSubject").value;
      if(!sectionId||!subjectId){$("#gradeRows").innerHTML=`<tr><td colspan="3"><div class="empty">اختر الشعبة والمادة</div></td></tr>`;return;}
      const [{data:enrollments,error:e1},{data:assessments,error:e2},{data:gradeRows,error:e3}]=await Promise.all([
        supabase.from("student_enrollments").select("student_id,students(id,student_number,full_name)").eq("section_id",sectionId),
        supabase.from("assessments").select("*").eq("section_id",sectionId).eq("subject_id",subjectId).order("assessment_date"),
        supabase.from("student_grades").select("*,assessments!inner(section_id,subject_id)")
      ]);
      if(e1||e2||e3){toast((e1||e2||e3).message,"error");return;}
      const relevant=(gradeRows||[]).filter(row=>row.assessments.section_id===sectionId&&row.assessments.subject_id===subjectId);
      const passing=Number($("#passingRate").value)||50;
      $("#gradeRows").innerHTML=(enrollments||[]).length?(enrollments||[]).map(row=>{
        const student=row.students;
        const cells=(assessments||[]).map(a=>{
          const g=relevant.find(x=>x.student_id===student.id&&x.assessment_id===a.id);
          return `<div>${esc(a.title)}: <b>${g?.score??"-"} / ${a.max_score}</b></div>`;
        }).join("");
        let total=0,max=0;
        (assessments||[]).forEach(a=>{max+=Number(a.max_score);const g=relevant.find(x=>x.student_id===student.id&&x.assessment_id===a.id);if(g)total+=Number(g.score);});
        const percent=max?total/max*100:0,state=percent>=passing?"ناجح":"راسب";
        return `<tr><td>${esc(student.full_name)}<br><small>${esc(student.student_number)}</small></td><td>${cells||"-"}<div>النسبة: ${percent.toFixed(1)}% - <span class="badge ${state==="ناجح"?"green":"red"}">${state}</span></div></td><td><button class="btn" data-enter="${student.id}">إدخال الدرجة</button></td></tr>`;
      }).join(""):`<tr><td colspan="3"><div class="empty">لا يوجد طلاب</div></td></tr>`;
    }
    $("#gradeSection").addEventListener("change",load);$("#gradeSubject").addEventListener("change",load);$("#passingRate").addEventListener("change",load);
    $("#addAssessment").addEventListener("click",()=>assessmentForm(load));
    $("#gradeRows").addEventListener("click",event=>{if(event.target.dataset.enter)gradeForm(event.target.dataset.enter,load);});
    await load();
  }
  function assessmentForm(onDone){
    const sectionId=$("#gradeSection").value,subjectId=$("#gradeSubject").value;
    if(!sectionId||!subjectId){toast("اختر الشعبة والمادة أولاً","error");return;}
    openModal("إضافة امتحان",`<form id="assessmentForm" class="form-grid"><label class="full">اسم الامتحان أو التقييم<input name="title" required></label><label>تاريخ الامتحان<input name="assessment_date" type="date" required value="${new Date().toISOString().slice(0,10)}"></label><label>الدرجة النهائية<input name="max_score" type="number" min="1" step="0.01" required value="100"></label><button class="btn primary wide full" type="submit">حفظ الامتحان</button></form>`);
    $("#assessmentForm").addEventListener("submit",async(event)=>{
      event.preventDefault();const p=Object.fromEntries(new FormData(event.currentTarget).entries());p.max_score=Number(p.max_score);p.section_id=sectionId;p.subject_id=subjectId;
      const {error}=await supabase.from("assessments").insert(p);
      if(error)toast(error.message,"error");else{closeModal();toast("تمت إضافة الامتحان");onDone();}
    });
  }
  async function gradeForm(studentId,onDone){
    const sectionId=$("#gradeSection").value,subjectId=$("#gradeSubject").value;
    const {data:assessments}=await supabase.from("assessments").select("*").eq("section_id",sectionId).eq("subject_id",subjectId).order("assessment_date");
    if(!assessments?.length){toast("أضف امتحاناً أولاً","error");return;}
    const {data:student}=await supabase.from("students").select("full_name").eq("id",studentId).single();
    openModal(`درجات الطالب: ${student?.full_name||""}`,`<form id="gradeForm" class="form-grid"><label class="full">الامتحان<select id="selectedAssessment">${assessments.map(a=>`<option value="${a.id}" data-max="${a.max_score}">${esc(a.title)} (من ${a.max_score})</option>`).join("")}</select></label><label class="full">الدرجة<input id="scoreValue" type="number" min="0" step="0.01" required></label><button class="btn primary wide full" type="submit">حفظ الدرجة</button></form>`);
    function updateScoreLimit(){const option=$("#selectedAssessment").selectedOptions[0];$("#scoreValue").max=option.dataset.max;}
    $("#selectedAssessment").addEventListener("change",updateScoreLimit);updateScoreLimit();
    $("#gradeForm").addEventListener("submit",async(event)=>{
      event.preventDefault();
      const assessmentId=$("#selectedAssessment").value;
      const option=$("#selectedAssessment").selectedOptions[0],max=Number(option.dataset.max);
      const score=Number($("#scoreValue").value);
      if(!Number.isFinite(score)||score<0||score>max){toast(`الدرجة يجب أن تكون بين 0 و ${max}`,"error");return;}
      const {error}=await supabase.from("student_grades").upsert({student_id:studentId,assessment_id:assessmentId,score},{onConflict:"student_id,assessment_id"});
      if(error)toast(error.message,"error");else{closeModal();toast("تم حفظ الدرجة");onDone();}
    });
  }

  async function reports() {
    main.innerHTML=`<section class="panel"><div class="panel-head"><h2>التقارير</h2><div><button class="btn" id="printReport">طباعة</button><button class="btn primary" id="exportCsv">تصدير Excel CSV</button></div></div><div class="toolbar"><label>نوع التقرير<select id="reportType"><option value="students">تقرير شامل عن الطلاب</option><option value="attendance">تقرير الحضور والغياب</option><option value="grades">تقرير الدرجات</option><option value="teachers">تقرير أداء المعلمين</option></select></label><label>من<input id="reportFrom" type="date"></label><label>إلى<input id="reportTo" type="date"></label></div><div class="table-wrap" id="reportOutput"></div></section>`;
    async function generate(){
      const type=$("#reportType").value,from=$("#reportFrom").value,to=$("#reportTo").value;
      let rows=[];
      if(type==="students"){rows=await requireTable("students",{order:{column:"full_name",ascending:true}});$("#reportOutput").innerHTML=tableHtml(["الرقم","الاسم","الحالة","ولي الأمر"],rows.map(r=>[r.student_number,r.full_name,{active:"مستمر",transferred:"منقول",graduated:"متخرج"}[r.status],r.guardian_name||"-"]));}
      if(type==="attendance"){let q=supabase.from("attendance").select("*,students(full_name),class_sections(name)");if(from)q=q.gte("attendance_date",from);if(to)q=q.lte("attendance_date",to);const {data,error}=await q;if(error){toast(error.message,"error");return;}rows=data||[];$("#reportOutput").innerHTML=tableHtml(["التاريخ","الطالب","الشعبة","الحالة"],rows.map(r=>[r.attendance_date,r.students?.full_name,r.class_sections?.name,({present:"حاضر",absent:"غائب",late:"متأخر",excused:"بعذر"})[r.status]]));}
      if(type==="grades"){const {data,error}=await supabase.from("student_grades").select("score,students(full_name),assessments(title,max_score,assessment_date)");if(error){toast(error.message,"error");return;}rows=data||[];$("#reportOutput").innerHTML=tableHtml(["الطالب","الامتحان","الدرجة","النهائية","التاريخ"],rows.map(r=>[r.students?.full_name,r.assessments?.title,r.score,r.assessments?.max_score,r.assessments?.assessment_date]));}
      if(type==="teachers"){rows=await requireTable("teachers",{order:{column:"full_name",ascending:true}});$("#reportOutput").innerHTML=tableHtml(["رقم الموظف","المعلم","المادة","الهاتف"],rows.map(r=>[r.employee_number,r.full_name,r.subject_name||"-",r.phone||"-"]));}
      $("#reportOutput").dataset.csv=JSON.stringify(rows);
    }
    function tableHtml(headers,body){return `<table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${body.length?body.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join("")}</tr>`).join(""):`<tr><td colspan="${headers.length}"><div class="empty">لا توجد بيانات للفترة المحددة</div></td></tr>`}</tbody></table>`;}
    $("#reportType").addEventListener("change",generate);$("#reportFrom").addEventListener("change",generate);$("#reportTo").addEventListener("change",generate);
    $("#printReport").addEventListener("click",()=>window.print());
    $("#exportCsv").addEventListener("click",()=>{
      const table=$("#reportOutput table");if(!table){toast("لا توجد بيانات للتصدير","error");return;}
      const rows=[...table.querySelectorAll("tr")].map(tr=>[...tr.querySelectorAll("th,td")].map(td=>`"${td.innerText.replace(/"/g,'""')}"`).join(","));
      const blob=new Blob(["\ufeff"+rows.join("\n")],{type:"text/csv;charset=utf-8"});
      const link=document.createElement("a");link.href=URL.createObjectURL(blob);link.download="school-report.csv";link.click();URL.revokeObjectURL(link.href);
    });
    await generate();
  }

  async function users(){
    if(profile.role!=="admin"){toast("هذه الصفحة للمدير فقط","error");navigate("dashboard");return;}
    main.innerHTML=`<section class="panel"><div class="panel-head"><h2>المستخدمون والصلاحيات</h2></div><div class="table-wrap"><table><thead><tr><th>الاسم</th><th>البريد الإلكتروني</th><th>الدور</th><th>الإجراء</th></tr></thead><tbody id="profileRows"></tbody></table></div><p class="empty">إنشاء حسابات تسجيل الدخول يتم من صفحة Authentication في مشروع Supabase؛ يُضاف ملف الصلاحية تلقائياً عند إنشاء المستخدم.</p></section>`;
    async function load(){
      const rows=await requireTable("profiles",{order:{column:"full_name",ascending:true}});
      $("#profileRows").innerHTML=rows.map(row=>`<tr><td>${esc(row.full_name)}</td><td>${esc(row.email)}</td><td><select data-role="${row.id}"><option value="admin" ${row.role==="admin"?"selected":""}>مدير النظام</option><option value="teacher" ${row.role==="teacher"?"selected":""}>معلم</option><option value="staff" ${row.role==="staff"?"selected":""}>موظف إداري</option></select></td><td><button class="btn" data-save="${row.id}">حفظ الصلاحية</button></td></tr>`).join("");
    }
    $("#profileRows").addEventListener("click",async event=>{
      const id=event.target.dataset.save;if(!id)return;
      const role=$("#profileRows").querySelector(`[data-role="${id}"]`).value;
      const {error}=await supabase.from("profiles").update({role}).eq("id",id);
      if(error)toast(error.message,"error");else{await audit("تغيير صلاحية","profiles",id,{role});toast("تم تحديث الصلاحية");load();}
    });
    await load();
  }

  init();

  async function studentForm(row = null) {
    const [sections, years] = await Promise.all([options("class_sections","name"), options("academic_years","name")]);
    let enrollment = null;
    if (row) {
      const { data } = await supabase.from("student_enrollments").select("section_id,academic_year_id").eq("student_id",row.id).maybeSingle();
      enrollment = data;
    }
    openModal(row ? "تعديل بيانات الطالب" : "إضافة طالب جديد", `<form id="studentForm"><div class="form-grid">
      <label>الرقم المدرسي<input name="student_number" required value="${esc(row?.student_number)}"></label>
      <label>الاسم الكامل<input name="full_name" required value="${esc(row?.full_name)}"></label>
      <label>تاريخ الميلاد<input name="birth_date" type="date" value="${esc(row?.birth_date)}"></label>
      <label>الجنس<select name="gender"><option value="">غير محدد</option><option value="male" ${row?.gender==="male"?"selected":""}>ذكر</option><option value="female" ${row?.gender==="female"?"selected":""}>أنثى</option></select></label>
      <label class="full">العنوان<textarea name="address">${esc(row?.address)}</textarea></label>
      <label>اسم ولي الأمر<input name="guardian_name" value="${esc(row?.guardian_name)}"></label>
      <label>رقم هاتف ولي الأمر<input name="guardian_phone" value="${esc(row?.guardian_phone)}"></label>
      <label>الشعبة الدراسية<select name="section_id" required><option value="">اختر الشعبة</option>${optionList(sections,"id","name",enrollment?.section_id)}</select></label>
      <label>السنة الدراسية<select name="academic_year_id" required><option value="">اختر السنة</option>${optionList(years,"id","name",enrollment?.academic_year_id)}</select></label>
      <label class="full">حالة الطالب<select name="status"><option value="active" ${(!row || row.status==="active")?"selected":""}>مستمر</option><option value="transferred" ${row?.status==="transferred"?"selected":""}>منقول</option><option value="graduated" ${row?.status==="graduated"?"selected":""}>متخرج</option></select></label>
    </div><button class="btn primary wide" type="submit">حفظ بيانات الطالب</button></form>`);
    $("#studentForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
      const sectionId = payload.section_id;
      const academicYearId = payload.academic_year_id;
      delete payload.section_id;
      delete payload.academic_year_id;
      if (!payload.birth_date) delete payload.birth_date;
      if (!payload.gender) delete payload.gender;
      const save = row
        ? await supabase.from("students").update(payload).eq("id", row.id)
        : await supabase.from("students").insert(payload).select("id").single();
      if (save.error) { toast(save.error.message, "error"); return; }
      const studentId = row?.id || save.data.id;
      const { error: enrollmentError } = await supabase.from("student_enrollments").upsert({
        student_id: studentId,
        section_id: sectionId,
        academic_year_id: academicYearId
      }, { onConflict: "student_id,academic_year_id" });
      if (enrollmentError) toast(enrollmentError.message, "error");
      else { await audit(row ? "تحديث" : "إضافة", "students", studentId, payload); closeModal(); toast("تم حفظ بيانات الطالب"); navigate("students"); }
    });
  }

  function studentProfile(row) {
    openModal("الملف الشخصي للطالب", `<div class="profile-grid"><div class="profile-avatar">${esc(row.full_name.charAt(0))}</div><div><h3>${esc(row.full_name)}</h3><p><b>الرقم المدرسي:</b> ${esc(row.student_number)}</p><p><b>تاريخ الميلاد:</b> ${fmtDate(row.birth_date)}</p><p><b>ولي الأمر:</b> ${esc(row.guardian_name || "-")}</p><p><b>الهاتف:</b> ${esc(row.guardian_phone || "-")}</p><p><b>العنوان:</b> ${esc(row.address || "-")}</p></div></div>`);
  }

  async function deleteRecord(table, id, labelField, label, onDone) {
    const { error } = await supabase.from(table).delete().eq("id", id);
    if (error) toast(error.message, "error");
    else { await audit("حذف", table, id, { [labelField]: label }); closeModal(); toast("تم الحذف بنجاح"); onDone?.(); }
  }

  async function classes() {
    main.innerHTML = `<section class="panel"><div class="panel-head"><h2>الصفوف والشعب</h2><div><button class="btn" id="addYear">+ سنة دراسية</button><button class="btn" id="addGrade">+ صف</button><button class="btn primary" id="addSection">+ شعبة</button></div></div><div class="table-wrap"><table><thead><tr><th>السنة</th><th>الصف</th><th>المرحلة</th><th>الشعبة</th><th>الطلاب</th><th>الإجراءات</th></tr></thead><tbody id="classRows"></tbody></table></div></section>`;
    $("#addYear").addEventListener("click", yearForm);
    $("#addGrade").addEventListener("click", gradeForm);
    $("#addSection").addEventListener("click", () => sectionForm());
    async function load() {
      try {
        const { data, error } = await supabase.from("class_sections").select("*,school_grades(id,name,stage),academic_years(name)").order("name");
        if (error) throw error;
        const { data: counts } = await supabase.from("student_enrollments").select("section_id");
        const countMap = (counts || []).reduce((acc,row) => (acc[row.section_id]=(acc[row.section_id]||0)+1,acc), {});
        $("#classRows").innerHTML = (data || []).length ? data.map((row) => `<tr><td>${esc(row.academic_years?.name)}</td><td>${esc(row.school_grades?.name)} <button class="icon-btn" title="تعديل الصف" data-edit-grade="${row.school_grades?.id}">✎</button></td><td>${esc(row.school_grades?.stage)}</td><td>${esc(row.name)}</td><td>${countMap[row.id] || 0}</td><td><div class="actions"><button class="btn" data-edit="${row.id}">تعديل</button><button class="btn danger" data-delete="${row.id}">حذف</button></div></td></tr>`).join("") : `<tr><td colspan="6"><div class="empty">لا توجد شعب</div></td></tr>`;
      } catch (error) { toast(error.message, "error"); }
    }
    $("#classRows").addEventListener("click", (event) => {
      if (event.target.dataset.editGrade) gradeFormById(event.target.dataset.editGrade);
      if (event.target.dataset.edit) sectionFormById(event.target.dataset.edit);
      if (event.target.dataset.delete && confirm("هل تريد حذف هذه الشعبة؟")) deleteRecord("class_sections", event.target.dataset.delete, "name", "شعبة", load);
    });
    await load();
  }

  function yearForm() {
    openModal("إضافة سنة دراسية", `<form id="yearForm" class="form-grid"><label class="full">اسم السنة<input name="name" placeholder="2026-2027" required></label><label>تاريخ البداية<input name="start_date" type="date" required></label><label>تاريخ النهاية<input name="end_date" type="date" required></label><label class="full"><input name="is_current" type="checkbox" style="width:auto"> السنة الحالية</label><button class="btn primary wide full" type="submit">حفظ</button></form>`);
    $("#yearForm").addEventListener("submit", async (event) => {
      event.preventDefault(); const fd = new FormData(event.currentTarget); const payload={name:fd.get("name"),start_date:fd.get("start_date"),end_date:fd.get("end_date"),is_current:fd.has("is_current")};
      if (payload.is_current) await supabase.from("academic_years").update({is_current:false}).neq("id","00000000-0000-0000-0000-000000000000");
      const {error}=await supabase.from("academic_years").insert(payload); if(error)toast(error.message,"error"); else{closeModal();toast("تمت إضافة السنة");navigate("classes");}
    });
  }
  function gradeForm(row=null) {
    openModal(row?"تعديل الصف":"إضافة صف",`<form id="gradeForm" class="form-grid"><label>اسم الصف<input name="name" required value="${esc(row?.name)}"></label><label>المرحلة<input name="stage" required value="${esc(row?.stage)}"></label><label>ترتيب العرض<input name="sort_order" type="number" value="${row?.sort_order||0}"></label><button class="btn primary wide full" type="submit">حفظ</button></form>`);
    $("#gradeForm").addEventListener("submit",async(event)=>{event.preventDefault();const p=Object.fromEntries(new FormData(event.currentTarget).entries());p.sort_order=Number(p.sort_order);const {error}=row?await supabase.from("school_grades").update(p).eq("id",row.id):await supabase.from("school_grades").insert(p);if(error)toast(error.message,"error");else{closeModal();toast("تم حفظ الصف");navigate("classes");}});
  }
  async function gradeFormById(id){
    const {data}=await supabase.from("school_grades").select("*").eq("id",id).single();
    if(!data)return;
    openModal("تعديل الصف",`<form id="gradeForm" class="form-grid"><label>اسم الصف<input name="name" required value="${esc(data.name)}"></label><label>المرحلة<input name="stage" required value="${esc(data.stage)}"></label><label>ترتيب العرض<input name="sort_order" type="number" value="${data.sort_order||0}"></label><div class="full" style="display:flex;gap:8px"><button class="btn primary" type="submit">حفظ</button><button class="btn danger" id="deleteGrade" type="button">حذف الصف</button></div></form>`);
    $("#gradeForm").addEventListener("submit",async(event)=>{
      event.preventDefault();const p=Object.fromEntries(new FormData(event.currentTarget).entries());p.sort_order=Number(p.sort_order);
      const {error}=await supabase.from("school_grades").update(p).eq("id",data.id);
      if(error)toast(error.message,"error");else{closeModal();toast("تم حفظ الصف");navigate("classes");}
    });
    $("#deleteGrade").addEventListener("click",()=>{if(confirm("هل تريد حذف هذا الصف؟"))deleteRecord("school_grades",data.id,"name",data.name,()=>navigate("classes"));});
  }
  async function sectionForm(row=null) {
    const [grades,years]=await Promise.all([options("school_grades"),options("academic_years","name")]);
    openModal(row?"تعديل الشعبة":"إضافة شعبة",`<form id="sectionForm" class="form-grid"><label>الصف<select name="grade_id" required><option value="">اختر الصف</option>${optionList(grades,"id","name",row?.grade_id)}</select></label><label>السنة الدراسية<select name="academic_year_id" required><option value="">اختر السنة</option>${optionList(years,"id","name",row?.academic_year_id)}</select></label><label class="full">اسم الشعبة<input name="name" required value="${esc(row?.name)}"></label><label class="full">الفصل / القاعة<input name="room" value="${esc(row?.room)}"></label><button class="btn primary wide full" type="submit">حفظ</button></form>`);
    $("#sectionForm").addEventListener("submit",async(event)=>{event.preventDefault();const p=Object.fromEntries(new FormData(event.currentTarget).entries());const {error}=row?await supabase.from("class_sections").update(p).eq("id",row.id):await supabase.from("class_sections").insert(p);if(error)toast(error.message,"error");else{closeModal();toast("تم حفظ الشعبة");navigate("classes");}});
  }
  async function sectionFormById(id){const {data}=await supabase.from("class_sections").select("*").eq("id",id).single();if(data)sectionForm(data);}

  async function teachers() {
    main.innerHTML=`<section class="panel"><div class="panel-head"><h2>المعلمين</h2><button class="btn primary" id="addTeacher">+ إضافة معلم</button></div><div class="table-wrap"><table><thead><tr><th>رقم الموظف</th><th>الاسم</th><th>المادة</th><th>الهاتف</th><th>البريد</th><th>الإجراءات</th></tr></thead><tbody id="teacherRows"></tbody></table></div></section>`;
    async function load(){const rows=await requireTable("teachers",{order:{column:"full_name",ascending:true}});$("#teacherRows").innerHTML=rows.length?rows.map(row=>`<tr><td>${esc(row.employee_number)}</td><td>${esc(row.full_name)}</td><td>${esc(row.subject_name||"-")}</td><td>${esc(row.phone||"-")}</td><td>${esc(row.email||"-")}</td><td><div class="actions"><button class="btn" data-edit="${row.id}">تعديل</button><button class="btn danger" data-delete="${row.id}">حذف</button></div></td></tr>`).join(""):`<tr><td colspan="6"><div class="empty">لا يوجد معلمون</div></td></tr>`;}
    $("#addTeacher").addEventListener("click",()=>teacherForm());
    $("#teacherRows").addEventListener("click",event=>{if(event.target.dataset.edit)teacherFormById(event.target.dataset.edit);if(event.target.dataset.delete&&confirm("هل تريد حذف المعلم؟"))deleteRecord("teachers",event.target.dataset.delete,"employee_number","معلم",load);});
    await load();
  }
  function teacherForm(row=null){
    openModal(row?"تعديل المعلم":"إضافة معلم",`<form id="teacherForm" class="form-grid"><label>رقم الموظف<input name="employee_number" required value="${esc(row?.employee_number)}"></label><label>الاسم الكامل<input name="full_name" required value="${esc(row?.full_name)}"></label><label>المادة التي يدرسها<input name="subject_name" value="${esc(row?.subject_name)}"></label><label>تاريخ التعيين<input name="hire_date" type="date" value="${esc(row?.hire_date)}"></label><label>رقم الهاتف<input name="phone" value="${esc(row?.phone)}"></label><label>البريد الإلكتروني<input name="email" type="email" value="${esc(row?.email)}"></label><button class="btn primary wide full" type="submit">حفظ</button></form>`);
    $("#teacherForm").addEventListener("submit",async(event)=>{event.preventDefault();const p=Object.fromEntries(new FormData(event.currentTarget).entries());Object.keys(p).forEach(k=>{if(!p[k])delete p[k]});const {error}=row?await supabase.from("teachers").update(p).eq("id",row.id):await supabase.from("teachers").insert(p);if(error)toast(error.message,"error");else{closeModal();toast("تم حفظ بيانات المعلم");navigate("teachers");}});
  }
  async function teacherFormById(id){const {data}=await supabase.from("teachers").select("*").eq("id",id).single();if(data)teacherForm(data);}

  async function subjects() {
    main.innerHTML=`<section class="panel"><div class="panel-head"><h2>المواد الدراسية</h2><button class="btn primary" id="addSubject">+ إضافة مادة</button></div><div class="table-wrap"><table><thead><tr><th>المادة</th><th>رمز المادة</th><th>المرحلة</th><th>الصف</th><th>المعلم</th><th>الدرجة النهائية</th><th>الإجراءات</th></tr></thead><tbody id="subjectRows"></tbody></table></div></section>`;
    async function load(){const {data,error}=await supabase.from("subjects").select("*,school_grades(name),teachers(full_name)").order("name");if(error){toast(error.message,"error");return;}$("#subjectRows").innerHTML=(data||[]).length?data.map(row=>`<tr><td>${esc(row.name)}</td><td>${esc(row.code||"-")}</td><td>${esc(row.stage||"-")}</td><td>${esc(row.school_grades?.name||"-")}</td><td>${esc(row.teachers?.full_name||"-")}</td><td>${row.max_score}</td><td><div class="actions"><button class="btn" data-edit="${row.id}">تعديل</button><button class="btn danger" data-delete="${row.id}">حذف</button></div></td></tr>`).join(""):`<tr><td colspan="7"><div class="empty">لا توجد مواد</div></td></tr>`;}
    $("#addSubject").addEventListener("click",()=>subjectForm());
    $("#subjectRows").addEventListener("click",event=>{if(event.target.dataset.edit)subjectFormById(event.target.dataset.edit);if(event.target.dataset.delete&&confirm("هل تريد حذف المادة؟"))deleteRecord("subjects",event.target.dataset.delete,"name","مادة",load);});
    await load();
  }
  async function subjectForm(row=null){
    const [grades,teachers]=await Promise.all([options("school_grades"),options("teachers","full_name","full_name")]);
    openModal(row?"تعديل المادة":"إضافة مادة",`<form id="subjectForm" class="form-grid"><label>اسم المادة<input name="name" required value="${esc(row?.name)}"></label><label>رمز المادة<input name="code" value="${esc(row?.code)}"></label><label>المرحلة<input name="stage" value="${esc(row?.stage)}"></label><label>الصف<select name="grade_id"><option value="">غير محدد</option>${optionList(grades,"id","name",row?.grade_id)}</select></label><label>المعلم المسؤول<select name="teacher_id"><option value="">غير محدد</option>${optionList(teachers,"id","full_name",row?.teacher_id)}</select></label><label>الدرجة النهائية<input name="max_score" type="number" min="1" step="0.01" required value="${row?.max_score||100}"></label><button class="btn primary wide full" type="submit">حفظ</button></form>`);
    $("#subjectForm").addEventListener("submit",async(event)=>{
      event.preventDefault();
      const p=Object.fromEntries(new FormData(event.currentTarget).entries());
      p.max_score=Number(p.max_score);
      ["grade_id","teacher_id","code","stage"].forEach(key=>{if(!p[key])delete p[key];});
      const {error}=row?await supabase.from("subjects").update(p).eq("id",row.id):await supabase.from("subjects").insert(p);
      if(error)toast(error.message,"error");else{await audit(row?"تحديث":"إضافة","subjects",row?.id||"",p);closeModal();toast("تم حفظ المادة");navigate("subjects");}
    });
  }
  async function subjectFormById(id){const {data}=await supabase.from("subjects").select("*").eq("id",id).single();if(data)subjectForm(data);}

  async function timetable() {
    main.innerHTML=`<section class="panel"><div class="panel-head"><h2>الجدول الأسبوعي</h2><button class="btn primary" id="addPeriod">+ إضافة حصة</button></div><div class="toolbar"><label>الشعبة<select id="timetableSection"></select></label></div><div class="table-wrap" id="timetableTable"></div></section>`;
    const sections=await options("class_sections","name");
    $("#timetableSection").innerHTML=`<option value="">اختر الشعبة</option>${optionList(sections,"id","name")}`;
    $("#addPeriod").addEventListener("click",()=>timetableForm());
    async function load(){
      const sectionId=$("#timetableSection").value;
      if(!sectionId){$("#timetableTable").innerHTML=`<div class="empty">اختر شعبة لعرض الجدول</div>`;return;}
      const {data,error}=await supabase.from("timetables").select("*,subjects(name),teachers(full_name)").eq("section_id",sectionId).order("day_of_week").order("period_number");
      if(error){toast(error.message,"error");return;}
      const days=["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"];
      const periods=[1,2,3,4,5,6,7,8];
      let html=`<table><thead><tr><th>الحصة</th>${days.map(day=>`<th>${day}</th>`).join("")}</tr></thead><tbody>`;
      periods.forEach(period=>{
        html+=`<tr><td>الحصة ${period}</td>`;
        days.forEach((_day,index)=>{
          const row=(data||[]).find(item=>item.day_of_week===index&&item.period_number===period);
          html+=`<td>${row?`${esc(row.subjects?.name)}<br><small>${esc(row.teachers?.full_name)}</small><div class="actions"><button class="btn" data-edit="${row.id}">تعديل</button></div>`:"-"}</td>`;
        });
        html+="</tr>";
      });
      html+="</tbody></table>";
      $("#timetableTable").innerHTML=html;
    }
    $("#timetableSection").addEventListener("change",load);
    $("#timetableTable").addEventListener("click",event=>{if(event.target.dataset.edit)timetableFormById(event.target.dataset.edit);});
    await load();
  }
  async function timetableForm(row=null){
    const [sections,subjects,teachers]=await Promise.all([options("class_sections","name"),options("subjects","name"),options("teachers","full_name","full_name")]);
    openModal(row?"تعديل الحصة":"إضافة حصة",`<form id="timetableForm" class="form-grid"><label>الشعبة<select name="section_id" required>${optionList(sections,"id","name",row?.section_id||$("#timetableSection")?.value)}</select></label><label>المادة<select name="subject_id" required>${optionList(subjects,"id","name",row?.subject_id)}</select></label><label>المعلم<select name="teacher_id" required>${optionList(teachers,"id","full_name",row?.teacher_id)}</select></label><label>اليوم<select name="day_of_week">${[["0","الأحد"],["1","الاثنين"],["2","الثلاثاء"],["3","الأربعاء"],["4","الخميس"],["5","الجمعة"],["6","السبت"]].map(x=>`<option value="${x[0]}" ${String(row?.day_of_week||0)==x[0]?"selected":""}>${x[1]}</option>`).join("")}</select></label><label>رقم الحصة<input name="period_number" type="number" min="1" max="20" required value="${row?.period_number||1}"></label><label>وقت البداية<input name="start_time" type="time" required value="${row?.start_time||"08:00"}"></label><label>وقت النهاية<input name="end_time" type="time" required value="${row?.end_time||"08:45"}"></label><button class="btn primary wide full" type="submit">حفظ الحصة</button></form>`);
    $("#timetableForm").addEventListener("submit",async(event)=>{
      event.preventDefault();const p=Object.fromEntries(new FormData(event.currentTarget).entries());p.day_of_week=Number(p.day_of_week);p.period_number=Number(p.period_number);
      if(p.end_time<=p.start_time){toast("وقت نهاية الحصة يجب أن يكون بعد وقت البداية","error");return;}
      const {data:sectionConflict}=await supabase.from("timetables").select("id").eq("section_id",p.section_id).eq("day_of_week",p.day_of_week).eq("period_number",p.period_number).neq("id",row?.id||"00000000-0000-0000-0000-000000000000").maybeSingle();
      if(sectionConflict){toast("توجد حصة مسجلة للشعبة في هذا اليوم والوقت","error");return;}
      const {data:teacherConflict}=await supabase.from("timetables").select("id").eq("teacher_id",p.teacher_id).eq("day_of_week",p.day_of_week).eq("start_time",p.start_time).eq("end_time",p.end_time).neq("id",row?.id||"00000000-0000-0000-0000-000000000000").maybeSingle();
      if(teacherConflict){toast("يوجد تعارض: المعلم لديه حصة أخرى في الوقت نفسه","error");return;}
      const {error}=row?await supabase.from("timetables").update(p).eq("id",row.id):await supabase.from("timetables").insert(p);
      if(error)toast(error.message,"error");else{closeModal();toast("تم حفظ الجدول");navigate("timetable");}
    });
  }
  async function timetableFormById(id){const {data}=await supabase.from("timetables").select("*").eq("id",id).single();if(data)timetableForm(data);}

  async function attendance() {
    main.innerHTML=`<section class="panel"><div class="panel-head"><h2>تسجيل الحضور والغياب</h2><button class="btn primary" id="saveAttendance">حفظ السجل</button></div><div class="toolbar"><label>الشعبة<select id="attendanceSection"></select></label><label>التاريخ<input id="attendanceDate" type="date" value="${new Date().toISOString().slice(0,10)}"></label></div><div class="table-wrap"><table><thead><tr><th>الطالب</th><th>الرقم المدرسي</th><th>الحالة</th></tr></thead><tbody id="attendanceRows"></tbody></table></div></section>`;
    const sections=await options("class_sections","name");
    $("#attendanceSection").innerHTML=`<option value="">اختر الشعبة</option>${optionList(sections,"id","name")}`;
    async function load(){
      const sectionId=$("#attendanceSection").value,date=$("#attendanceDate").value;
      if(!sectionId){$("#attendanceRows").innerHTML=`<tr><td colspan="3"><div class="empty">اختر شعبة لعرض الطلاب</div></td></tr>`;return;}
      const {data:enrollments,error}=await supabase.from("student_enrollments").select("student_id,students(id,student_number,full_name)").eq("section_id",sectionId);
      if(error){toast(error.message,"error");return;}
      const ids=(enrollments||[]).map(row=>row.student_id);
      const {data:existing}=ids.length?await supabase.from("attendance").select("*").eq("section_id",sectionId).eq("attendance_date",date).in("student_id",ids):{data:[]};
      const existingMap=(existing||[]).reduce((acc,row)=>(acc[row.student_id]=row,acc),{});
      $("#attendanceRows").innerHTML=(enrollments||[]).length?(enrollments||[]).map(row=>{
        const student=row.students,status=existingMap[row.student_id]?.status||"present";
        return `<tr><td>${esc(student.full_name)}</td><td>${esc(student.student_number)}</td><td><div class="attendance-grid" data-student="${student.id}">${[["present","حاضر"],["absent","غائب"],["late","متأخر"],["excused","بعذر"]].map(([key,label])=>`<button class="${status===key?"active":""}" data-status="${key}">${label}</button>`).join("")}</div></td></tr>`;
      }).join(""):`<tr><td colspan="3"><div class="empty">لا يوجد طلاب مسجلون في هذه الشعبة</div></td></tr>`;
    }
    $("#attendanceSection").addEventListener("change",load);$("#attendanceDate").addEventListener("change",load);
    $("#attendanceRows").addEventListener("click",event=>{const button=event.target.closest("button[data-status]");if(!button)return;button.parentElement.querySelectorAll("button").forEach(b=>b.classList.remove("active"));button.classList.add("active");});
    $("#saveAttendance").addEventListener("click",async()=>{
      const sectionId=$("#attendanceSection").value,date=$("#attendanceDate").value;
      if(!sectionId){toast("اختر الشعبة أولاً","error");return;}
      const rows=[...document.querySelectorAll("#attendanceRows .attendance-grid")].map(grid=>({student_id:grid.dataset.student,section_id:sectionId,attendance_date:date,status:grid.querySelector("button.active")?.dataset.status||"present",created_by:profile.id}));
      if(!rows.length){toast("لا توجد سجلات للحفظ","error");return;}
      const {error}=await supabase.from("attendance").upsert(rows,{onConflict:"student_id,section_id,attendance_date"});
      if(error)toast(error.message,"error");else{await audit("تسجيل حضور","attendance",sectionId,{attendance_date:date,count:rows.length});toast("تم حفظ سجل الحضور");load();}
    });
    await load();
  }
