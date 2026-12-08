// BIM Loading · Web to XML — complemento para Navisworks Manage 2025 / 2026 / 2027
// Lee el XML «Web to XML» exportado desde la plataforma de coordinación BIM Loading y actualiza
// el Clash Detective: estatus, asignado a, aprobado por, fecha de aprobación y comentarios.
// (C# 5: se compila en la PC del usuario contra las DLL de su Navisworks al instalar.)
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Windows.Forms;
using System.Xml;
using Autodesk.Navisworks.Api;
using Autodesk.Navisworks.Api.Clash;
using Autodesk.Navisworks.Api.Plugins;

namespace BIMLoading.WebToXml
{
    /// <summary>Pestaña «BIM Loading» en la cinta de opciones de Navisworks.</summary>
    [Plugin("BIMLoadingRibbon", "BIMLoading", DisplayName = "BIM Loading")]
    [RibbonLayout("BIMLoadingRibbon.xaml")]
    [RibbonTab("ID_BIMLoading_Tab", DisplayName = "BIM Loading")]
    [Command("ID_BL_WebToXml", DisplayName = "Web to XML", Icon = "Images\\WebToXml_16.png", LargeIcon = "Images\\WebToXml_32.png",
        ToolTip = "Web to XML", ExtendedToolTip = "Actualiza el Clash Detective (estatus, asignado, aprobado por, fecha de aprobación y comentarios) con el XML exportado desde la plataforma de coordinación BIM Loading.")]
    [Command("ID_BL_Plataforma", DisplayName = "Plataforma", Icon = "Images\\Plataforma_16.png", LargeIcon = "Images\\Plataforma_32.png",
        ToolTip = "Plataforma de coordinación", ExtendedToolTip = "Abre la plataforma de coordinación BIM Loading directamente en el proyecto vinculado a este modelo. La primera vez te pide el enlace del proyecto.")]
    [Command("ID_BL_ExportGlb", DisplayName = "Exportar GLB", Icon = "Images\\ExportGlb_16.png", LargeIcon = "Images\\ExportGlb_32.png",
        ToolTip = "Exportar GLB", ExtendedToolTip = "Exporta el modelo (o la selección) a un GLB ligero para la plataforma de coordinación, en las mismas coordenadas que el Clash Detective y con el Element ID de cada elemento.")]
    [Command("ID_BL_Vincular", DisplayName = "Vincular proyecto", Icon = "Images\\Vincular_16.png", LargeIcon = "Images\\Vincular_32.png",
        ToolTip = "Vincular proyecto", ExtendedToolTip = "Cambia el proyecto de la plataforma de coordinación vinculado a este modelo de Navisworks.")]
    [Command("ID_BL_Publicar", DisplayName = "Publicar ronda", Icon = "Images\\Publicar_16.png", LargeIcon = "Images\\Publicar_32.png",
        ToolTip = "Publicar ronda", ExtendedToolTip = "Crea una ronda nueva en la plataforma directo desde Clash Detective: interferencias, comentarios, capturas y el modelo GLB (mismas coordenadas). La plataforma calcula nuevas, persistentes y reabiertas.")]
    [Command("ID_BL_Sincronizar", DisplayName = "Sincronizar", Icon = "Images\\Sincronizar_16.png", LargeIcon = "Images\\Sincronizar_32.png",
        ToolTip = "Sincronizar con la plataforma", ExtendedToolTip = "Comparte en la plataforma lo de Clash Detective (Status, Assigned To, Priority, Description, Approved By / Date, Resolved By / Date y comentarios). Eliges el test y la ronda. Si la plataforma pidió sincronizar hacia Navisworks, primero te ofrece aplicarlo.")]
    [Command("ID_BL_Traer", DisplayName = "Traer seguimiento", Icon = "Images\\Traer_16.png", LargeIcon = "Images\\Traer_32.png",
        ToolTip = "Traer seguimiento", ExtendedToolTip = "Aplica a Clash Detective lo que el equipo registró en la plataforma (estatus, asignado a, aprobado por / fecha y comentarios nuevos), sin descargar XML.")]
    [Command("ID_BL_Subir", DisplayName = "Subir estatus", Icon = "Images\\Subir_16.png", LargeIcon = "Images\\Subir_32.png",
        ToolTip = "Subir estatus", ExtendedToolTip = "Manda a la última ronda de la plataforma los estatus, «Asignado a» y «Aprobado por» editados en Clash Detective.")]
    [Command("ID_BL_Panel", DisplayName = "Panel en vivo", Icon = "Images\\PanelVivo_16.png", LargeIcon = "Images\\PanelVivo_32.png",
        ToolTip = "Panel de coordinación en vivo", ExtendedToolTip = "Muestra u oculta el panel con las interferencias de la plataforma: seguimiento, responsables y comentarios en vivo. Clic en una fila para ir a la interferencia; comenta y cambia el seguimiento desde Navisworks.")]
    [Command("ID_BL_Sesion", DisplayName = "Sesión", Icon = "Images\\Sesion_16.png", LargeIcon = "Images\\Sesion_32.png",
        ToolTip = "Sesión de la plataforma", ExtendedToolTip = "Muestra con qué cuenta estás conectado a la plataforma de coordinación y permite cerrar la sesión.")]
    public class BIMLoadingRibbon : CommandHandlerPlugin
    {
        public override int ExecuteCommand(string name, params string[] parameters)
        {
            if (name == "ID_BL_WebToXml") return new WebToXmlPlugin().Execute();
            if (name == "ID_BL_ExportGlb") return new ExportGlbPlugin().Execute();
            if (name == "ID_BL_Plataforma") { PlatformLink.Open(false); return 0; }
            if (name == "ID_BL_Vincular") { PlatformLink.Open(true); return 0; }
#if BL_LINK
            if (name == "ID_BL_Publicar") return PublishRound.Run();
            if (name == "ID_BL_Sincronizar") return SyncTracking.Sync();
            if (name == "ID_BL_Traer") return SyncTracking.Pull();
            if (name == "ID_BL_Subir") return SyncTracking.Push();
            if (name == "ID_BL_Panel") { CoordPane.Toggle(); return 0; }
            if (name == "ID_BL_Sesion") { SessionInfo(); return 0; }
#else
            if (name == "ID_BL_Publicar" || name == "ID_BL_Sincronizar" || name == "ID_BL_Traer" || name == "ID_BL_Subir" || name == "ID_BL_Panel" || name == "ID_BL_Sesion")
                MessageBox.Show("Esta función no se pudo instalar en tu Navisworks (error al compilar).\nEnvía el archivo de registro %APPDATA%\\BIMLoading\\instalacion.log a BIM Loading.", "BIM Loading", MessageBoxButtons.OK, MessageBoxIcon.Warning);
#endif
            return 0;
        }

#if BL_LINK
        private static void SessionInfo()
        {
            if (!Api.HasSession)
            {
                if (MessageBox.Show("No has iniciado sesión en la plataforma de coordinación.\n¿Iniciar sesión ahora?", "BIM Loading · Sesión", MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes)
                    Api.Token(true);
                return;
            }
            if (MessageBox.Show("Conectado a la plataforma como:\n" + Api.Email + "\n\n¿Cerrar la sesión en esta PC?", "BIM Loading · Sesión", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                Api.SignOut();
        }
#endif

        public override CommandState CanExecuteCommand(string name)
        {
            CommandState st = new CommandState(true);
            if (name == "ID_BL_Plataforma" || name == "ID_BL_Vincular" || name == "ID_BL_Sesion") return st;
            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
            st.IsEnabled = doc != null && !doc.IsClear;
            return st;
        }
    }

    /// <summary>Botón «Plataforma»: abre la plataforma de coordinación en el proyecto vinculado al modelo abierto.</summary>
    internal static class PlatformLink
    {
        internal const string Home = "https://coordinacion.bimloading.com/";
        private static string StoreFile
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "BIMLoading", "proyectos.txt"); }
        }

        private static string DocKey()
        {
            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
            string f = doc != null ? doc.FileName : null;
            return string.IsNullOrEmpty(f) ? "(sin archivo)" : f.ToLowerInvariant();
        }

        private static Dictionary<string, string> Load()
        {
            Dictionary<string, string> d = new Dictionary<string, string>();
            try
            {
                if (File.Exists(StoreFile))
                    foreach (string line in File.ReadAllLines(StoreFile, Encoding.UTF8))
                    {
                        int i = line.IndexOf('\t');
                        if (i > 0) d[line.Substring(0, i)] = line.Substring(i + 1);
                    }
            }
            catch { }
            return d;
        }

        private static void Save(Dictionary<string, string> d)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(StoreFile));
                List<string> lines = new List<string>();
                foreach (KeyValuePair<string, string> kv in d) lines.Add(kv.Key + "\t" + kv.Value);
                File.WriteAllLines(StoreFile, lines.ToArray(), Encoding.UTF8);
            }
            catch { }
        }

        /// <summary>Convierte lo pegado (enlace completo o ID) en el enlace del proyecto; null si no es válido.</summary>
        internal static string Normalize(string s)
        {
            if (s == null) return null;
            s = s.Trim();
            int i = s.IndexOf("#/p/", StringComparison.OrdinalIgnoreCase);
            string id = i >= 0 ? s.Substring(i + 4) : s;
            int j = id.IndexOfAny(new char[] { '/', '?', '~', ' ' });
            if (j >= 0) id = id.Substring(0, j);
            Guid g;
            if (!Guid.TryParse(id, out g)) return null;
            return Home + "#/p/" + g.ToString();
        }

        /// <summary>ID del proyecto de la plataforma vinculado al modelo abierto (null si no hay vínculo).</summary>
        internal static string LinkedProjectId()
        {
            string url;
            if (!Load().TryGetValue(DocKey(), out url)) return null;
            int i = url.IndexOf("#/p/", StringComparison.OrdinalIgnoreCase);
            return i >= 0 ? url.Substring(i + 4).Trim('/') : null;
        }

        /// <summary>Vincula el modelo abierto con un proyecto de la plataforma.</summary>
        internal static void SetLink(string projectId)
        {
            Dictionary<string, string> d = Load();
            d[DocKey()] = Home + "#/p/" + projectId;
            Save(d);
        }

        internal static void Launch(string url)
        {
            try { System.Diagnostics.Process.Start(url); }
            catch (Exception ex) { MessageBox.Show("No se pudo abrir el navegador:\n" + ex.Message, "BIM Loading", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
        }

        internal static void Open(bool change)
        {
            string key = DocKey();
            Dictionary<string, string> d = Load();
            string url;
            if (!change && d.TryGetValue(key, out url)) { Launch(url); return; }
            string current;
            d.TryGetValue(key, out current);
            string picked = Ask(current);
            if (picked == null) return;            // cancelado
            if (picked == "") { Launch(Home); return; } // solo la plataforma
            d[key] = picked;
            Save(d);
            Launch(picked);
        }

#if BL_LINK
        /// <summary>Lista de proyectos de la plataforma. Devuelve el enlace, "" (abrir sin proyecto) o null (cancelar).</summary>
        private static string Ask(string current)
        {
            List<Dictionary<string, object>> list;
            try { list = Api.List(Api.Call("projects", null), "projects"); }
            catch (OperationCanceledException) { return null; }
            catch (Exception ex) { MessageBox.Show("No se pudo leer la lista de proyectos:\n" + ex.Message, "BIM Loading", MessageBoxButtons.OK, MessageBoxIcon.Error); return null; }

            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
            string model = doc != null && !string.IsNullOrEmpty(doc.FileName) ? Path.GetFileName(doc.FileName) : "(modelo sin guardar)";
            string curId = current != null && current.IndexOf("#/p/", StringComparison.OrdinalIgnoreCase) >= 0 ? current.Substring(current.IndexOf("#/p/", StringComparison.OrdinalIgnoreCase) + 4).Trim('/') : null;

            Form f = new Form();
            f.Text = "BIM Loading · Vincular proyecto";
            f.FormBorderStyle = FormBorderStyle.FixedDialog;
            f.StartPosition = FormStartPosition.CenterScreen;
            f.MinimizeBox = false; f.MaximizeBox = false;
            f.ClientSize = new System.Drawing.Size(620, 380);
            f.Font = new System.Drawing.Font("Segoe UI", 9f);
            Label l = new Label();
            l.SetBounds(16, 12, 588, 36);
            l.Text = "Modelo: " + model + "\nElige el proyecto de la plataforma de coordinación (doble clic para vincular):";
            ListView lv = new ListView();
            lv.SetBounds(16, 52, 588, 270);
            lv.View = System.Windows.Forms.View.Details; lv.FullRowSelect = true; lv.MultiSelect = false; lv.HideSelection = false; lv.GridLines = true;
            lv.Columns.Add("Proyecto", 260); lv.Columns.Add("Número", 140); lv.Columns.Add("Cliente", 165);
            foreach (Dictionary<string, object> p in list)
            {
                ListViewItem it = new ListViewItem(Api.Str(p, "name") ?? "");
                it.SubItems.Add(Api.Str(p, "code") ?? "");
                it.SubItems.Add(Api.Str(p, "client") ?? "");
                it.Tag = Api.Str(p, "id");
                lv.Items.Add(it);
                if (curId != null && string.Equals(curId, (string)it.Tag, StringComparison.OrdinalIgnoreCase)) it.Selected = true;
            }
            if (lv.SelectedItems.Count == 0 && lv.Items.Count > 0) lv.Items[0].Selected = true;
            Button ok = new Button(); ok.Text = "Vincular y abrir"; ok.SetBounds(16, 334, 150, 32);
            Button home = new Button(); home.Text = "Abrir solo la plataforma"; home.SetBounds(176, 334, 190, 32);
            Button cancel = new Button(); cancel.Text = "Cancelar"; cancel.SetBounds(504, 334, 100, 32);
            string result = null;
            EventHandler pick = delegate
            {
                if (lv.SelectedItems.Count == 0) return;
                result = Normalize((string)lv.SelectedItems[0].Tag);
                if (result != null) f.Close();
            };
            ok.Click += pick;
            lv.DoubleClick += pick;
            home.Click += delegate { result = ""; f.Close(); };
            cancel.Click += delegate { result = null; f.Close(); };
            f.AcceptButton = ok; f.CancelButton = cancel;
            f.Controls.AddRange(new Control[] { l, lv, ok, home, cancel });
            if (lv.Items.Count == 0) l.Text = "Modelo: " + model + "\nTu cuenta aún no participa en ningún proyecto de la plataforma.";
            f.ShowDialog();
            return result;
        }
#else
        /// <summary>Respaldo sin enlace directo: pegar el enlace del proyecto.</summary>
        private static string Ask(string current)
        {
            Form f = new Form();
            f.Text = "BIM Loading · Vincular proyecto";
            f.FormBorderStyle = FormBorderStyle.FixedDialog;
            f.StartPosition = FormStartPosition.CenterScreen;
            f.MinimizeBox = false; f.MaximizeBox = false;
            f.ClientSize = new System.Drawing.Size(560, 170);
            f.Font = new System.Drawing.Font("Segoe UI", 9f);
            Label l = new Label();
            l.SetBounds(16, 14, 528, 36);
            l.Text = "Pega el enlace del proyecto (Plataforma › Mis proyectos › ⋮ › Editar datos y ubicación › Enlace para Navisworks):";
            TextBox t = new TextBox();
            t.SetBounds(16, 56, 528, 24);
            t.Text = current ?? "";
            Label err = new Label();
            err.SetBounds(16, 84, 528, 20);
            err.ForeColor = System.Drawing.Color.Firebrick;
            Button ok = new Button(); ok.Text = "Vincular y abrir"; ok.SetBounds(16, 122, 150, 32);
            Button home = new Button(); home.Text = "Abrir solo la plataforma"; home.SetBounds(176, 122, 190, 32);
            Button cancel = new Button(); cancel.Text = "Cancelar"; cancel.SetBounds(444, 122, 100, 32);
            string result = null;
            ok.Click += delegate
            {
                string u = Normalize(t.Text);
                if (u == null) { err.Text = "Pega el enlace del proyecto (debe contener #/p/…)."; return; }
                result = u; f.Close();
            };
            home.Click += delegate { result = ""; f.Close(); };
            cancel.Click += delegate { result = null; f.Close(); };
            f.AcceptButton = ok; f.CancelButton = cancel;
            f.Controls.AddRange(new Control[] { l, t, err, ok, home, cancel });
            f.ShowDialog();
            return result;
        }
#endif
    }

    [Plugin("WebToXml", "BIMLoading", DisplayName = "Web to XML", ToolTip = "Actualiza el Clash Detective con el XML «Web to XML» de la plataforma de coordinación BIM Loading")]
    [AddInPlugin(AddInLocation.None)] // solo en la pestaña «BIM Loading» (no en «Tool add-ins»)
    public class WebToXmlPlugin : AddInPlugin
    {
        private class Stats
        {
            public int Found, Missing, Status, Assigned, ApprovedBy, ApprovedDate, Comments, Errors;
            public List<string> MissingNames = new List<string>();
            public List<string> MissingTests = new List<string>();
            public List<string> ErrorMsgs = new List<string>();
        }

        /// <summary>Uso normal: abre un diálogo. Automatizado: parameters[0] = ruta del XML, parameters[1] = ruta del registro (sin ventanas).</summary>
        public override int Execute(params string[] parameters)
        {
            bool silent = parameters != null && parameters.Length > 0 && !string.IsNullOrEmpty(parameters[0]);
            string logPath = (parameters != null && parameters.Length > 1) ? parameters[1] : null;
            try
            {
                Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
                if (doc == null || doc.IsClear)
                    return Fail(silent, logPath, "No hay ningún modelo abierto en Navisworks.");

                string path = silent ? parameters[0] : null;
                if (!silent)
                {
                    using (OpenFileDialog dlg = new OpenFileDialog())
                    {
                        dlg.Title = "Web to XML · elige el XML exportado de la plataforma de coordinación";
                        dlg.Filter = "XML de Clash Detective (*.xml)|*.xml";
                        if (dlg.ShowDialog() != DialogResult.OK) return 0;
                        path = dlg.FileName;
                    }
                }

                XmlDocument xml = new XmlDocument();
                xml.Load(path);
                XmlNodeList xmlTests = xml.SelectNodes("//clashtest");
                if (xmlTests == null || xmlTests.Count == 0)
                    return Fail(silent, logPath, "El archivo no contiene tests de Clash Detective (<clashtest>).");

                DocumentClash dclash = doc.GetClash();
                if (dclash == null) return Fail(silent, logPath, "Este documento no tiene Clash Detective.");
                DocumentClashTests data = dclash.TestsData;

                if (!silent)
                {
                    DialogResult ok = MessageBox.Show(
                        "Se actualizará el Clash Detective con el archivo:\n" + Path.GetFileName(path) +
                        "\n\nCampos: Estatus, Asignado a, Aprobado por, Fecha de aprobación y Comentarios nuevos." +
                        "\nLas interferencias se buscan por su GUID (o por nombre dentro del mismo test)." +
                        "\n\nSe recomienda guardar una copia del NWF/NWD antes. ¿Continuar?",
                        "BIM Loading · Web to XML", MessageBoxButtons.OKCancel, MessageBoxIcon.Question);
                    if (ok != DialogResult.OK) return 0;
                }

                Stats st = new Stats();
                string me = Environment.UserName;

                using (Transaction tx = doc.BeginTransaction("BIM Loading · Web to XML"))
                {
                    foreach (XmlNode tNode in xmlTests)
                    {
                        string tName = Attr(tNode, "name");
                        ClashTest test = FindTest(data, tName);
                        if (test == null) { st.MissingTests.Add(tName); continue; }

                        Dictionary<Guid, ClashResult> byGuid = new Dictionary<Guid, ClashResult>();
                        Dictionary<string, ClashResult> byName = new Dictionary<string, ClashResult>(StringComparer.OrdinalIgnoreCase);
                        Collect(test.Children, byGuid, byName);

                        XmlNodeList results = tNode.SelectNodes(".//clashresult");
                        foreach (XmlNode rNode in results)
                        {
                            string name = Attr(rNode, "name");
                            ClashResult r = null;
                            Guid g;
                            if (Guid.TryParse(Attr(rNode, "guid"), out g)) byGuid.TryGetValue(g, out r);
                            if (r == null && !string.IsNullOrEmpty(name)) byName.TryGetValue(name, out r);
                            if (r == null) { st.Missing++; if (st.MissingNames.Count < 40) st.MissingNames.Add(tName + " / " + name); continue; }
                            st.Found++;
                            try { Apply(data, r, rNode, st, me); }
                            catch (Exception ex) { st.Errors++; if (st.ErrorMsgs.Count < 20) st.ErrorMsgs.Add(name + ": " + ex.Message); }
                        }
                    }
                    tx.Commit();
                }

                string summary = Summary(path, st);
                if (logPath != null) File.WriteAllText(logPath, summary, Encoding.UTF8);
                if (!silent) MessageBox.Show(summary, "BIM Loading · Web to XML", MessageBoxButtons.OK, st.Errors > 0 ? MessageBoxIcon.Warning : MessageBoxIcon.Information);
                return 0;
            }
            catch (Exception ex)
            {
                return Fail(silent, logPath, "Error: " + ex.Message + "\n" + ex.StackTrace);
            }
        }

        private static int Fail(bool silent, string logPath, string msg)
        {
            if (logPath != null) File.WriteAllText(logPath, "ERROR\n" + msg, Encoding.UTF8);
            if (!silent) MessageBox.Show(msg, "BIM Loading · Web to XML", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }

        private static string Attr(XmlNode n, string a)
        {
            XmlAttribute at = n.Attributes != null ? n.Attributes[a] : null;
            return at != null ? at.Value : "";
        }

        private static string ChildText(XmlNode n, string tag)
        {
            XmlNode c = n.SelectSingleNode(tag);
            return c != null ? c.InnerText.Trim() : null;
        }

        private static ClashTest FindTest(DocumentClashTests data, string name)
        {
            return FindTestIn(data.Value.TestsRoot.Children, name);
        }

        private static ClashTest FindTestIn(SavedItemCollection items, string name)
        {
            foreach (SavedItem it in items)
            {
                ClashTest t = it as ClashTest;
                if (t != null)
                {
                    if (string.Equals(t.DisplayName, name, StringComparison.OrdinalIgnoreCase)) return t;
                    continue;
                }
                GroupItem g = it as GroupItem;
                if (g != null)
                {
                    ClashTest f = FindTestIn(g.Children, name);
                    if (f != null) return f;
                }
            }
            return null;
        }

        private static void Collect(SavedItemCollection items, Dictionary<Guid, ClashResult> byGuid, Dictionary<string, ClashResult> byName)
        {
            foreach (SavedItem it in items)
            {
                ClashResult r = it as ClashResult;
                if (r != null)
                {
                    if (!byGuid.ContainsKey(r.Guid)) byGuid[r.Guid] = r;
                    if (!string.IsNullOrEmpty(r.DisplayName) && !byName.ContainsKey(r.DisplayName)) byName[r.DisplayName] = r;
                    continue;
                }
                GroupItem g = it as GroupItem;
                if (g != null) Collect(g.Children, byGuid, byName);
            }
        }

        private static bool ParseStatus(string s, out ClashResultStatus st)
        {
            st = ClashResultStatus.New;
            if (string.IsNullOrEmpty(s)) return false;
            s = s.Trim().ToLowerInvariant();
            if (s.StartsWith("new")) { st = ClashResultStatus.New; return true; }
            if (s.StartsWith("act")) { st = ClashResultStatus.Active; return true; }
            if (s.StartsWith("rev")) { st = ClashResultStatus.Reviewed; return true; }
            if (s.StartsWith("app")) { st = ClashResultStatus.Approved; return true; }
            if (s.StartsWith("res")) { st = ClashResultStatus.Resolved; return true; }
            return false;
        }

        private static DateTime? ParseDate(XmlNode parent)
        {
            if (parent == null) return null;
            XmlNode d = parent.SelectSingleNode("date");
            if (d != null && Attr(d, "year") != "")
            {
                try
                {
                    return new DateTime(Int(Attr(d, "year")), Int(Attr(d, "month")), Int(Attr(d, "day")),
                        Int(Attr(d, "hour")), Int(Attr(d, "minute")), Int(Attr(d, "second")));
                }
                catch { return null; }
            }
            DateTime dt;
            if (DateTime.TryParse(parent.InnerText, CultureInfo.InvariantCulture, DateTimeStyles.None, out dt)) return dt;
            return null;
        }

        private static int Int(string s)
        {
            int v;
            return int.TryParse(s, out v) ? v : 0;
        }

        private static string AName(Assignee a)
        {
            return (a != null && a.Assigned) ? (a.DisplayName ?? "") : "";
        }

        private static void Apply(DocumentClashTests data, ClashResult r, XmlNode n, Stats st, string me)
        {
            // Aprobado por (se usa también como responsable del cambio de estatus)
            string approvedBy = ChildText(n, "approvedby");
            Assignee approver = !string.IsNullOrEmpty(approvedBy) ? new Assignee(approvedBy) : new Assignee(me);

            // 1) Estatus
            string sText = Attr(n, "status");
            if (string.IsNullOrEmpty(sText)) sText = ChildText(n, "resultstatus");
            ClashResultStatus target;
            if (ParseStatus(sText, out target) && r.Status != target)
            {
                data.TestsEditResultStatus(r, target, approver);
                st.Status++;
            }

            // 2) Asignado a
            string assigned = ChildText(n, "assignedto") ?? "";
            if (assigned != AName(r.AssignedTo))
            {
                data.TestsEditResultAssignedTo(r, assigned.Length > 0 ? new Assignee(assigned) : new Assignee());
                st.Assigned++;
            }

            // 3) Aprobado por
            if (!string.IsNullOrEmpty(approvedBy) && approvedBy != AName(r.ApprovedBy))
            {
                data.TestsEditResultApprovedBy(r, new Assignee(approvedBy));
                st.ApprovedBy++;
            }

            // 4) Fecha de aprobación
            DateTime? ad = ParseDate(n.SelectSingleNode("approveddate"));
            if (ad.HasValue && (!r.ApprovedTime.HasValue || r.ApprovedTime.Value.Date != ad.Value.Date))
            {
                data.TestsEditResultApprovedTime(r, ad.Value);
                st.ApprovedDate++;
            }

            // 5) Comentarios: se agregan los que aún no existen (no se borra nada)
            XmlNodeList cs = n.SelectNodes("comments/comment");
            if (cs != null && cs.Count > 0)
            {
                HashSet<string> have = new HashSet<string>();
                foreach (Comment c in r.Comments) have.Add((c.Body ?? "").Trim());
                CommentCollection cc = new CommentCollection(r.Comments);
                int added = 0;
                foreach (XmlNode cn in cs)
                {
                    string body = ChildText(cn, "body");
                    if (string.IsNullOrEmpty(body)) body = cn.InnerText.Trim();
                    if (string.IsNullOrEmpty(body) || have.Contains(body)) continue;
                    string user = ChildText(cn, "user");
                    Comment c = new Comment(body, CommentStatusOf(Attr(cn, "status")), new Assignee(string.IsNullOrEmpty(user) ? me : user));
                    DateTime? cd = ParseDate(cn.SelectSingleNode("createddate"));
                    if (cd.HasValue) c.CreationDate = cd.Value;
                    cc.Add(c);
                    have.Add(body);
                    added++;
                }
                if (added > 0)
                {
                    data.TestsEditResultComments(r, cc);
                    st.Comments += added;
                }
            }
        }

        private static CommentStatus CommentStatusOf(string s)
        {
            s = (s ?? "").ToLowerInvariant();
            if (s.StartsWith("act")) return CommentStatus.Active;
            if (s.StartsWith("app")) return CommentStatus.Approved;
            if (s.StartsWith("res")) return CommentStatus.Resolved;
            return CommentStatus.New;
        }

        private static string Summary(string path, Stats st)
        {
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("Archivo: " + Path.GetFileName(path));
            sb.AppendLine();
            sb.AppendLine("Interferencias encontradas: " + st.Found);
            sb.AppendLine("  · Estatus cambiados: " + st.Status);
            sb.AppendLine("  · «Asignado a» cambiados: " + st.Assigned);
            sb.AppendLine("  · «Aprobado por» cambiados: " + st.ApprovedBy);
            sb.AppendLine("  · Fechas de aprobación cambiadas: " + st.ApprovedDate);
            sb.AppendLine("  · Comentarios agregados: " + st.Comments);
            if (st.MissingTests.Count > 0) sb.AppendLine("\nTests que no existen en este modelo: " + string.Join(", ", st.MissingTests.ToArray()));
            if (st.Missing > 0)
            {
                sb.AppendLine("\nInterferencias del XML que no están en el modelo: " + st.Missing);
                foreach (string m in st.MissingNames) sb.AppendLine("  - " + m);
                if (st.Missing > st.MissingNames.Count) sb.AppendLine("  …");
            }
            if (st.Errors > 0)
            {
                sb.AppendLine("\nErrores: " + st.Errors);
                foreach (string m in st.ErrorMsgs) sb.AppendLine("  - " + m);
            }
            return sb.ToString();
        }
    }
}
