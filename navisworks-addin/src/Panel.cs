// BIM Loading · panel acoplable «Coordinación» dentro de Navisworks.
// Lista las interferencias de la última ronda de la plataforma con su seguimiento y comentarios, se actualiza
// en vivo (cada 20 s) y permite comentar y cambiar el seguimiento sin salir de Navisworks. Clic en una fila =
// Navisworks va a esa interferencia (rojo / verde).
// (C# 5: se compila en la PC del usuario contra las DLL de su Navisworks al instalar.)
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Threading;
using System.Windows.Forms;
using Autodesk.Navisworks.Api;
using Autodesk.Navisworks.Api.Plugins;
using Color = System.Drawing.Color;
using Font = System.Drawing.Font;

#if BL_LINK
namespace BIMLoading.WebToXml
{
    [Plugin("BLCoordPane", "BIMLoading", DisplayName = "BIM Loading · Coordinación", ToolTip = "Interferencias de la plataforma de coordinación, en vivo")]
    [DockPanePlugin(460, 720, FixedSize = false)]
    public class CoordPane : DockPanePlugin
    {
        internal const string Id = "BLCoordPane.BIMLoading";
        private static CoordView view;

        public override Control CreateControlPane()
        {
            view = new CoordView();
            view.CreateControl();
            return view;
        }

        public override void DestroyControlPane(Control pane)
        {
            if (pane != null) pane.Dispose();
            view = null;
        }

        /// <summary>Muestra u oculta el panel (botón «Panel en vivo»).</summary>
        internal static void Toggle()
        {
            PluginRecord pr = Autodesk.Navisworks.Api.Application.Plugins.FindPlugin(Id);
            if (pr == null || !(pr is DockPanePluginRecord) || !pr.IsEnabled)
            {
                MessageBox.Show("No se encontró el panel de BIM Loading. Vuelve a instalar el complemento.", "BIM Loading");
                return;
            }
            if (pr.LoadedPlugin == null) pr.LoadPlugin();
            DockPanePlugin p = pr.LoadedPlugin as DockPanePlugin;
            if (p == null) return;
            p.Visible = !p.Visible;
            if (p.Visible && view != null) view.Reload();
        }

        internal static void RefreshIfOpen()
        {
            if (view != null && !view.IsDisposed) view.Reload();
        }
    }

    internal class CoordView : UserControl
    {
        private static readonly string[] TrkIds = { "abierta", "en_proceso", "resuelta", "validada", "no_aplica" };
        private static readonly string[] TrkLabels = { "Abierta", "En proceso", "Resuelta", "Validada", "No aplica" };
        private static string TrkLabel(string id)
        {
            int i = Array.IndexOf(TrkIds, id ?? "abierta");
            return i >= 0 ? TrkLabels[i] : (id ?? "");
        }

        private readonly Label head = new Label();
        private readonly TextBox search = new TextBox();
        private readonly ComboBox filter = new ComboBox();
        private readonly ListView list = new ListView();
        private readonly Label info = new Label();
        private readonly TextBox comments = new TextBox();
        private readonly TextBox newComment = new TextBox();
        private readonly ComboBox trk = new ComboBox();
        private readonly Label status = new Label();
        private readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
        private bool applyingSync;
        private readonly HashSet<string> doneSync = new HashSet<string>();

        private string projectId;
        private string since;
        private string roundLabel = "";
        private bool busy;
        private readonly List<Dictionary<string, object>> rows = new List<Dictionary<string, object>>();
        private readonly Dictionary<string, Dictionary<string, object>> byKey = new Dictionary<string, Dictionary<string, object>>();
        private string current;                 // «idRonda|clash_key» de la fila elegida
        private List<string> roundIds;          // rondas elegidas (null = la última, automático)
        private string roundsProject;
        private readonly Button roundsBtn = new Button();

        private static string RowKey(Dictionary<string, object> c) { return (Api.Str(c, "_round_id") ?? "") + "|" + (Api.Str(c, "clash_key") ?? ""); }

        /// <summary>Filas (de cualquiera de las rondas cargadas) de una interferencia.</summary>
        private IEnumerable<Dictionary<string, object>> RowsOf(string clashKey)
        {
            foreach (Dictionary<string, object> c in rows) if (Api.Str(c, "clash_key") == clashKey) yield return c;
        }

        public CoordView()
        {
            Font = new Font("Segoe UI", 9f);
            BackColor = Color.White;
            Dock = DockStyle.Fill;

            Panel top = new Panel(); top.Dock = DockStyle.Top; top.Height = 92; top.Padding = new Padding(6);
            head.SetBounds(6, 4, 420, 34); head.Font = new Font("Segoe UI", 9f, FontStyle.Bold); head.Anchor = AnchorStyles.Left | AnchorStyles.Top | AnchorStyles.Right;
            Button reload = new Button(); reload.Text = "↻ Actualizar"; reload.SetBounds(6, 40, 96, 26); reload.Click += delegate { Reload(); };
            Button apply = new Button(); apply.Text = "Aplicar a Clash Detective"; apply.SetBounds(106, 40, 170, 26); apply.Click += delegate { ApplyAll(); };
            Button web = new Button(); web.Text = "Abrir web"; web.SetBounds(280, 40, 80, 26);
            web.Click += delegate { if (projectId != null) PlatformLink.Launch(PlatformLink.Home + "#/p/" + projectId + "/asignaciones"); };
            roundsBtn.Text = "Rondas: última ▾"; roundsBtn.SetBounds(364, 40, 150, 26); roundsBtn.Click += delegate { PickRounds(); };
            search.SetBounds(6, 68, 200, 22); search.TextChanged += delegate { Fill(); };
            SetCue(search, "Buscar…");
            filter.DropDownStyle = ComboBoxStyle.DropDownList; filter.SetBounds(210, 68, 150, 22);
            filter.Items.AddRange(new object[] { "Pendientes", "Todas", "Abierta", "En proceso", "Resuelta", "Validada", "No aplica" });
            filter.SelectedIndex = 0;
            filter.SelectedIndexChanged += delegate { Fill(); };
            top.Controls.AddRange(new Control[] { head, reload, apply, web, roundsBtn, search, filter });

            list.Dock = DockStyle.Fill;
            list.View = System.Windows.Forms.View.Details;
            list.FullRowSelect = true;
            list.HideSelection = false;
            list.MultiSelect = false;
            list.Columns.Add("Ronda", 46);
            list.Columns.Add("Test", 110);
            list.Columns.Add("Interferencia", 90);
            list.Columns.Add("Estatus", 70);
            list.Columns.Add("Seguimiento", 80);
            list.Columns.Add("Responsable", 110);
            list.Columns.Add("💬", 32);
            list.SelectedIndexChanged += delegate { OnPick(); };

            Panel bottom = new Panel(); bottom.Dock = DockStyle.Bottom; bottom.Height = 250; bottom.Padding = new Padding(6);
            info.Dock = DockStyle.Top; info.Height = 40;
            comments.Dock = DockStyle.Fill; comments.Multiline = true; comments.ReadOnly = true; comments.ScrollBars = ScrollBars.Vertical; comments.BackColor = Color.FromArgb(248, 250, 252);
            Panel act = new Panel(); act.Dock = DockStyle.Bottom; act.Height = 96;
            newComment.SetBounds(0, 4, 360, 44); newComment.Multiline = true; newComment.Anchor = AnchorStyles.Left | AnchorStyles.Top | AnchorStyles.Right;
            Button send = new Button(); send.Text = "Comentar"; send.SetBounds(0, 52, 90, 26); send.Click += delegate { SendComment(); };
            trk.DropDownStyle = ComboBoxStyle.DropDownList; trk.SetBounds(100, 54, 120, 24); trk.Items.AddRange(TrkLabels);
            Button setTrk = new Button(); setTrk.Text = "Cambiar seguimiento"; setTrk.SetBounds(224, 52, 136, 26); setTrk.Click += delegate { SetTracking(); };
            act.Controls.AddRange(new Control[] { newComment, send, trk, setTrk });
            bottom.Controls.Add(comments);
            bottom.Controls.Add(act);
            bottom.Controls.Add(info);

            status.Dock = DockStyle.Bottom; status.Height = 20; status.ForeColor = Color.DimGray; status.Padding = new Padding(6, 2, 0, 0);

            Controls.Add(list);
            Controls.Add(top);
            Controls.Add(bottom);
            Controls.Add(status);

            timer.Interval = 20000;
            timer.Tick += delegate { Poll(); };
            timer.Start();
            head.Text = "Coordinación · sin proyecto vinculado";
            Load += delegate { BeginInvoke(new MethodInvoker(Reload)); };
        }

        private static void SetCue(TextBox t, string cue)
        {
            t.ForeColor = Color.Gray; t.Text = cue;
            t.GotFocus += delegate { if (t.ForeColor == Color.Gray) { t.Text = ""; t.ForeColor = Color.Black; } };
            t.LostFocus += delegate { if (t.Text.Length == 0) { t.ForeColor = Color.Gray; t.Text = cue; } };
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) { timer.Stop(); timer.Dispose(); }
            base.Dispose(disposing);
        }

        // ------------------------------------------------------------------ datos
        internal void Reload()
        {
            if (busy) return;
            projectId = PlatformLink.LinkedProjectId();
            if (projectId == null) { head.Text = "Coordinación · vincula este modelo con un proyecto («Vincular proyecto» o «Publicar ronda»)."; rows.Clear(); Fill(); return; }
            if (Api.Token(true) == null) { status.Text = "Sin sesión en la plataforma."; return; }
            if (roundsProject != projectId) { roundIds = null; roundsProject = projectId; roundsBtn.Text = "Rondas: última ▾"; }
            busy = true;
            status.Text = "Leyendo la plataforma…";
            string pid = projectId;
            List<string> ids = roundIds != null ? new List<string>(roundIds) : new List<string> { null };
            ThreadPool.QueueUserWorkItem(delegate
            {
                List<Dictionary<string, object>> results = new List<Dictionary<string, object>>(); string err = null;
                try
                {
                    foreach (string rid in ids)
                    {
                        Dictionary<string, object> b = new Dictionary<string, object>();
                        b["project_id"] = pid;
                        if (rid != null) b["round_id"] = rid;
                        Dictionary<string, object> r1 = Api.CallQuiet("pull", b);
                        if (r1 == null) { err = "sin sesión"; break; }
                        results.Add(r1);
                    }
                }
                catch (Exception ex) { err = ex.Message; }
                Ui(delegate
                {
                    busy = false;
                    if (err != null) { status.Text = "Error: " + err; return; }
                    rows.Clear(); byKey.Clear();
                    // de la ronda más antigua a la más reciente (al aplicar, gana la más reciente)
                    results.Sort(delegate (Dictionary<string, object> a, Dictionary<string, object> b2)
                    {
                        return Api.Num(Api.Obj(a, "round") ?? new Dictionary<string, object>(), "number", 0).CompareTo(Api.Num(Api.Obj(b2, "round") ?? new Dictionary<string, object>(), "number", 0));
                    });
                    List<string> labels = new List<string>();
                    foreach (Dictionary<string, object> res in results)
                    {
                        Dictionary<string, object> round = Api.Obj(res, "round");
                        if (round == null) continue;
                        string rid = Api.Str(round, "id"), rnum = "R" + Api.Str(round, "number");
                        labels.Add(rnum + (results.Count == 1 ? " · " + Api.Str(round, "name") : ""));
                        foreach (Dictionary<string, object> c in Api.List(res, "clashes"))
                        {
                            if (Api.Str(c, "clash_key") == null) continue;
                            c["_round_id"] = rid; c["_round"] = rnum;
                            string k = RowKey(c);
                            if (byKey.ContainsKey(k)) continue;
                            rows.Add(c); byKey[k] = c;
                        }
                        since = Api.Str(res, "server_time");
                    }
                    if (labels.Count == 0) { head.Text = "El proyecto aún no tiene rondas."; Fill(); return; }
                    roundLabel = string.Join(" + ", labels.ToArray());
                    head.Text = roundLabel + "  ·  " + rows.Count + " interferencias  ·  " + Api.Email;
                    Fill();
                    status.Text = "En vivo · actualizado " + DateTime.Now.ToString("HH:mm:ss");
                });
            });
        }

        /// <summary>Elegir una o varias rondas del proyecto para ver y actualizar.</summary>
        private void PickRounds()
        {
            projectId = PlatformLink.LinkedProjectId();
            if (projectId == null) { MessageBox.Show("Vincula primero este modelo con un proyecto («Vincular proyecto» o «Publicar ronda»).", "BIM Loading"); return; }
            object o;
            try { o = Api.Get("/rest/v1/rounds?select=id,number,name,issued_at&project_id=eq." + Uri.EscapeDataString(projectId) + "&order=number.desc"); }
            catch (OperationCanceledException) { return; }
            catch (Exception ex) { MessageBox.Show("No se pudieron leer las rondas:\n" + ex.Message, "BIM Loading"); return; }
            object[] arr = o as object[];
            if (arr == null || arr.Length == 0) { MessageBox.Show("El proyecto aún no tiene rondas.", "BIM Loading"); return; }
            Form f = new Form();
            f.Text = "BIM Loading · Rondas a actualizar";
            f.FormBorderStyle = FormBorderStyle.FixedDialog; f.StartPosition = FormStartPosition.CenterScreen;
            f.MinimizeBox = false; f.MaximizeBox = false;
            f.Font = new Font("Segoe UI", 9f);
            f.ClientSize = new System.Drawing.Size(380, 340);
            Label l = new Label(); l.Text = "Marca una o varias rondas:"; l.SetBounds(12, 10, 356, 18);
            CheckBox auto = new CheckBox(); auto.Text = "Siempre la última ronda (automático)"; auto.SetBounds(12, 30, 356, 22); auto.Checked = roundIds == null;
            CheckedListBox cl = new CheckedListBox(); cl.SetBounds(12, 56, 356, 228); cl.CheckOnClick = true;
            List<string> ids = new List<string>();
            foreach (object it in arr)
            {
                Dictionary<string, object> r = it as Dictionary<string, object>;
                if (r == null) continue;
                string id = Api.Str(r, "id");
                ids.Add(id);
                bool on = roundIds != null ? roundIds.Contains(id) : ids.Count == 1;
                cl.Items.Add("R" + Api.Str(r, "number") + " · " + Api.Str(r, "name") + "   (" + Api.Str(r, "issued_at") + ")", on);
            }
            cl.Enabled = !auto.Checked;
            auto.CheckedChanged += delegate { cl.Enabled = !auto.Checked; };
            Button ok = new Button(); ok.Text = "Actualizar"; ok.SetBounds(12, 296, 110, 30);
            Button all = new Button(); all.Text = "Todas"; all.SetBounds(130, 296, 80, 30);
            Button cancel = new Button(); cancel.Text = "Cancelar"; cancel.SetBounds(278, 296, 90, 30);
            bool go = false;
            all.Click += delegate { auto.Checked = false; for (int i = 0; i < cl.Items.Count; i++) cl.SetItemChecked(i, true); };
            ok.Click += delegate
            {
                if (!auto.Checked && cl.CheckedIndices.Count == 0) { MessageBox.Show("Marca al menos una ronda.", f.Text); return; }
                go = true; f.Close();
            };
            cancel.Click += delegate { f.Close(); };
            f.AcceptButton = ok; f.CancelButton = cancel;
            f.Controls.AddRange(new Control[] { l, auto, cl, ok, all, cancel });
            f.ShowDialog();
            if (!go) return;
            if (auto.Checked) { roundIds = null; roundsBtn.Text = "Rondas: última ▾"; }
            else
            {
                roundIds = new List<string>();
                foreach (int i in cl.CheckedIndices) roundIds.Add(ids[i]);
                roundsBtn.Text = roundIds.Count == 1 ? "Rondas: " + cl.Items[cl.CheckedIndices[0]].ToString().Split(' ')[0] + " ▾" : "Rondas: " + roundIds.Count + " ▾";
            }
            roundsProject = projectId;
            current = null;
            Reload();
        }

        private void Poll()
        {
            if (busy || projectId == null || since == null || !Visible) return;
            busy = true;
            string pid = projectId, s = since;
            ThreadPool.QueueUserWorkItem(delegate
            {
                Dictionary<string, object> res = null;
                try
                {
                    Dictionary<string, object> b = new Dictionary<string, object>();
                    b["project_id"] = pid; b["since"] = s;
                    res = Api.CallQuiet("changes", b);
                }
                catch { }
                Ui(delegate
                {
                    busy = false;
                    if (res == null) { status.Text = "En vivo · sin conexión (" + DateTime.Now.ToString("HH:mm") + ")"; return; }
                    since = Api.Str(res, "server_time") ?? since;
                    Dictionary<string, object> lr = Api.Obj(res, "latest_round");
                    string label = lr != null ? "R" + Api.Str(lr, "number") + " · " + Api.Str(lr, "name") : roundLabel;
                    if (roundIds == null && lr != null && label != roundLabel) { status.Text = "Nueva ronda en la plataforma: " + label; Reload(); return; }
                    int n = 0;
                    foreach (Dictionary<string, object> t in Api.List(res, "tracking"))
                        foreach (Dictionary<string, object> row in RowsOf(Api.Str(t, "clash_key") ?? "")) { row["tracking"] = t; n++; }
                    List<string> news = new List<string>();
                    foreach (Dictionary<string, object> c in Api.List(res, "comments"))
                    {
                        bool added = false;
                        foreach (Dictionary<string, object> row in RowsOf(Api.Str(c, "clash_key") ?? ""))
                        {
                            List<Dictionary<string, object>> cs = Api.List(row, "comments");
                            bool dup = false;
                            foreach (Dictionary<string, object> x in cs) if (Api.Str(x, "id") == Api.Str(c, "id")) dup = true;
                            if (dup) continue;
                            cs.Add(c);
                            row["comments"] = cs;
                            added = true;
                        }
                        if (!added) continue;
                        news.Add(Api.Str(c, "author") + ": " + Api.Str(c, "body"));
                        n++;
                    }
                    // sincronización pedida desde la plataforma → se aplica en Clash Detective
                    List<Dictionary<string, object>> reqs = Api.List(res, "sync_requests");
                    if (reqs.Count > 0 && !applyingSync)
                    {
                        applyingSync = true;
                        try
                        {
                            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
                            if (doc != null && !doc.IsClear)
                            {
                                List<string> msgs = new List<string>();
                                foreach (Dictionary<string, object> q in reqs)
                                    if (doneSync.Add(Api.Str(q, "id") ?? ""))
                                        try { msgs.Add(SyncTracking.ApplyRequest(doc, pid, q)); } catch (Exception ex) { msgs.Add("No se pudo aplicar: " + ex.Message); }
                                if (msgs.Count > 0)
                                {
                                    status.Text = "Sincronizado desde la plataforma · " + DateTime.Now.ToString("HH:mm");
                                    MessageBox.Show("La plataforma pidió sincronizar (" + (Api.Str(reqs[0], "requested_name") ?? "equipo") + ") y ya se aplicó en Clash Detective:\n\n" + string.Join("\n", msgs.ToArray()) + "\n\nGuarda el NWF/NWD para conservar los cambios.", "BIM Loading · Sincronizar", MessageBoxButtons.OK, MessageBoxIcon.Information);
                                }
                            }
                        }
                        finally { applyingSync = false; }
                    }
                    if (n > 0) { Fill(); if (current != null) ShowDetail(current); }
                    status.Text = "En vivo · " + DateTime.Now.ToString("HH:mm:ss") + (n > 0 ? " · " + n + " cambio(s)" : "") + (news.Count > 0 ? " · 💬 " + news[news.Count - 1] : "");
                });
            });
        }

        private void Ui(MethodInvoker a)
        {
            if (IsDisposed) return;
            try { BeginInvoke(a); } catch { }
        }

        private bool Visible2(Dictionary<string, object> c)
        {
            Dictionary<string, object> t = Api.Obj(c, "tracking");
            string st = t != null ? Api.Str(t, "tracking_status") ?? "abierta" : "abierta";
            int f = filter.SelectedIndex;
            if (f == 0 && !(st == "abierta" || st == "en_proceso")) return false;
            if (f >= 2 && st != TrkIds[f - 2]) return false;
            string q = search.ForeColor == Color.Gray ? "" : search.Text.Trim().ToLowerInvariant();
            if (q.Length > 0)
            {
                string hay = ((Api.Str(c, "test_name") ?? "") + " " + (Api.Str(c, "name") ?? "") + " " + (t != null ? Api.Str(t, "responsible_email") : "") + " " + (Api.Str(c, "grid_location") ?? "")).ToLowerInvariant();
                if (hay.IndexOf(q, StringComparison.Ordinal) < 0) return false;
            }
            return true;
        }

        private void Fill()
        {
            list.BeginUpdate();
            list.Items.Clear();
            int shown = 0;
            foreach (Dictionary<string, object> c in rows)
            {
                if (!Visible2(c)) continue;
                if (++shown > 3000) break; // la lista se mantiene ágil; usa el buscador para el resto
                Dictionary<string, object> t = Api.Obj(c, "tracking");
                string st = t != null ? Api.Str(t, "tracking_status") : "abierta";
                ListViewItem it = new ListViewItem(new string[] {
                    Api.Str(c, "_round") ?? "", Api.Str(c, "test_name") ?? "", Api.Str(c, "name") ?? "", Api.Str(c, "status") ?? "", TrkLabel(st),
                    t != null ? (Api.Str(t, "responsible_email") ?? "") : "", Api.List(c, "comments").Count.ToString() });
                it.Tag = RowKey(c);
                if (st == "abierta") it.ForeColor = Color.Firebrick;
                else if (st == "en_proceso") it.ForeColor = Color.DarkOrange;
                else if (st == "resuelta") it.ForeColor = Color.SteelBlue;
                else if (st == "validada") it.ForeColor = Color.ForestGreen;
                if (current != null && (string)it.Tag == current) it.Selected = true;
                list.Items.Add(it);
            }
            list.EndUpdate();
        }

        private void OnPick()
        {
            if (list.SelectedItems.Count == 0) return;
            string key = list.SelectedItems[0].Tag as string;
            if (key == null) return;
            current = key;
            ShowDetail(key);
            // Navisworks va a la interferencia
            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
            if (doc == null || doc.IsClear) return;
            Dictionary<string, NavClash.Row> k = new Dictionary<string, NavClash.Row>(), n = new Dictionary<string, NavClash.Row>();
            try
            {
                NavClash.Index(doc, k, n);
                NavClash.Row row;
                Dictionary<string, object> c = byKey[key];
                if (!k.TryGetValue(Api.Str(c, "clash_key") ?? "", out row)) n.TryGetValue(((Api.Str(c, "test_name") ?? "") + "|" + (Api.Str(c, "name") ?? "")).ToLowerInvariant(), out row);
                if (row != null) NavClash.Show(doc, row.Result, true);
                else status.Text = "Esta interferencia no está en el modelo abierto.";
            }
            catch (Exception ex) { status.Text = "No se pudo mostrar: " + ex.Message; }
        }

        private void ShowDetail(string key)
        {
            Dictionary<string, object> c;
            if (!byKey.TryGetValue(key, out c)) return;
            Dictionary<string, object> t = Api.Obj(c, "tracking");
            string st = t != null ? Api.Str(t, "tracking_status") : "abierta";
            info.Text = (Api.Str(c, "name") ?? "") + " · " + (Api.Str(c, "test_name") ?? "") + "\nEstatus " + (Api.Str(c, "status") ?? "") +
                "  ·  Seguimiento: " + TrkLabel(st) + (t != null && Api.Str(t, "responsible_email") != null ? "  ·  " + Api.Str(t, "responsible_email") : "") +
                (t != null && Api.Str(t, "due_date") != null ? "  ·  compromiso " + Api.Str(t, "due_date") : "");
            System.Text.StringBuilder sb = new System.Text.StringBuilder();
            foreach (Dictionary<string, object> m in Api.List(c, "comments"))
            {
                DateTime d;
                string when = DateTime.TryParse(Api.Str(m, "date") ?? "", CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out d) ? d.ToLocalTime().ToString("dd/MM HH:mm") : "";
                sb.Append(when).Append("  ").Append(Api.Str(m, "author")).Append(":\r\n  ").Append(Api.Str(m, "body")).Append("\r\n\r\n");
            }
            comments.Text = sb.Length > 0 ? sb.ToString() : "(sin comentarios en la plataforma)";
            int i = Array.IndexOf(TrkIds, st ?? "abierta");
            trk.SelectedIndex = i >= 0 ? i : 0;
        }

        // ------------------------------------------------------------------ acciones
        private void SendComment()
        {
            if (current == null || projectId == null) return;
            string body = newComment.Text.Trim();
            if (body.Length == 0) return;
            try
            {
                Dictionary<string, object> b = new Dictionary<string, object>();
                b["project_id"] = projectId; b["clash_key"] = Api.Str(byKey[current], "clash_key"); b["body"] = body;
                Dictionary<string, object> res = Api.Call("comment", b);
                Dictionary<string, object> cm = Api.Obj(res, "comment");
                Dictionary<string, object> x = new Dictionary<string, object>();
                x["id"] = Api.Str(cm, "id"); x["author"] = Api.Str(cm, "author"); x["body"] = Api.Str(cm, "body"); x["date"] = Api.Str(cm, "created_at");
                foreach (Dictionary<string, object> row in RowsOf(Api.Str(byKey[current], "clash_key")))
                {
                    List<Dictionary<string, object>> cs = Api.List(row, "comments");
                    cs.Add(x);
                    row["comments"] = cs;
                }
                newComment.Text = "";
                ShowDetail(current);
                Fill();
                status.Text = "Comentario enviado a la plataforma.";
            }
            catch (OperationCanceledException) { }
            catch (Exception ex) { MessageBox.Show("No se pudo comentar:\n" + ex.Message, "BIM Loading"); }
        }

        private void SetTracking()
        {
            if (current == null || projectId == null || trk.SelectedIndex < 0) return;
            try
            {
                Dictionary<string, object> b = new Dictionary<string, object>();
                string ck = Api.Str(byKey[current], "clash_key");
                b["project_id"] = projectId; b["clash_keys"] = new string[] { ck }; b["tracking_status"] = TrkIds[trk.SelectedIndex];
                Api.Call("set_tracking", b);
                foreach (Dictionary<string, object> row in RowsOf(ck))
                {
                    Dictionary<string, object> t = Api.Obj(row, "tracking") ?? new Dictionary<string, object>();
                    t["tracking_status"] = TrkIds[trk.SelectedIndex];
                    row["tracking"] = t;
                }
                ShowDetail(current);
                Fill();
                status.Text = "Seguimiento actualizado en la plataforma.";
            }
            catch (OperationCanceledException) { }
            catch (Exception ex) { MessageBox.Show("No se pudo cambiar el seguimiento:\n" + ex.Message, "BIM Loading"); }
        }

        private void ApplyAll()
        {
            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
            if (doc == null || doc.IsClear || rows.Count == 0) return;
            if (MessageBox.Show("Se aplicará al Clash Detective lo registrado en la plataforma (" + roundLabel + "): estatus, asignado, aprobado y comentarios nuevos.\n¿Continuar?", "BIM Loading", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
            int found, missing, changed, cms;
            try
            {
                SyncTracking.ApplyRows(doc, rows, out found, out missing, out changed, out cms);
                status.Text = "Clash Detective: " + changed + " con cambios, " + cms + " comentarios agregados" + (missing > 0 ? ", " + missing + " no están en el modelo" : "") + ".";
            }
            catch (Exception ex) { MessageBox.Show("No se pudo aplicar:\n" + ex.Message, "BIM Loading"); }
        }
    }
}
#endif
