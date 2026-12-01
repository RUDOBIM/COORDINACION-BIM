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
    public class BIMLoadingRibbon : CommandHandlerPlugin
    {
        public override int ExecuteCommand(string name, params string[] parameters)
        {
            if (name == "ID_BL_WebToXml") return new WebToXmlPlugin().Execute();
            return 0;
        }

        public override CommandState CanExecuteCommand(string name)
        {
            CommandState st = new CommandState(true);
            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
            st.IsEnabled = doc != null && !doc.IsClear;
            return st;
        }
    }

    [Plugin("WebToXml", "BIMLoading", DisplayName = "Web to XML", ToolTip = "Actualiza el Clash Detective con el XML «Web to XML» de la plataforma de coordinación BIM Loading")]
    [AddInPlugin(AddInLocation.AddIn)]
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
