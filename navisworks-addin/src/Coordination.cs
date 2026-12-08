// BIM Loading · enlace directo Navisworks ↔ plataforma de coordinación
//   «Publicar ronda»    → lee Clash Detective (tests, interferencias, comentarios), toma capturas, exporta y sube el
//                          GLB y crea la ronda en la plataforma, con su seguimiento (nuevas / persistentes / reabiertas)
//   «Traer seguimiento» → aplica a Clash Detective lo que el equipo cambió en la plataforma (sin archivos XML)
//   «Subir estatus»     → manda a la plataforma los estatus / asignaciones editados en Navisworks
// (C# 5: se compila en la PC del usuario contra las DLL de su Navisworks al instalar.)
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;
using Autodesk.Navisworks.Api;
using Autodesk.Navisworks.Api.Clash;
using NwColor = Autodesk.Navisworks.Api.Color;

#if BL_LINK
namespace BIMLoading.WebToXml
{
    /// <summary>Lectura de Clash Detective y conversión al formato de la plataforma.</summary>
    internal static class NavClash
    {
        internal class Row
        {
            public ClashTest Test;
            public ClashResult Result;
            public string Group;
        }

        internal static List<ClashTest> Tests(Document doc)
        {
            List<ClashTest> l = new List<ClashTest>();
            DocumentClash dc = doc.GetClash();
            if (dc == null) return l;
            CollectTests(dc.TestsData.Value.TestsRoot.Children, l);
            return l;
        }

        private static void CollectTests(SavedItemCollection items, List<ClashTest> l)
        {
            foreach (SavedItem it in items)
            {
                ClashTest t = it as ClashTest;
                if (t != null) { l.Add(t); continue; }
                GroupItem g = it as GroupItem;
                if (g != null) CollectTests(g.Children, l);
            }
        }

        internal static List<Row> Results(ClashTest t)
        {
            List<Row> l = new List<Row>();
            CollectResults(t, t.Children, null, l);
            return l;
        }

        private static void CollectResults(ClashTest t, SavedItemCollection items, string group, List<Row> l)
        {
            foreach (SavedItem it in items)
            {
                ClashResult r = it as ClashResult;
                if (r != null) { Row row = new Row(); row.Test = t; row.Result = r; row.Group = group; l.Add(row); continue; }
                GroupItem g = it as GroupItem;
                if (g != null) CollectResults(t, g.Children, g.DisplayName, l);
            }
        }

        /// <summary>Llave de seguimiento (igual que la plataforma): «guid:» + GUID de Navisworks.</summary>
        internal static string Key(ClashResult r)
        {
            return "guid:" + r.Guid.ToString().ToLowerInvariant();
        }

        /// <summary>Nombre de un Assignee (o texto), según la versión de la API.</summary>
        internal static string Who(object a)
        {
            if (a == null) return "";
            Assignee s = a as Assignee;
            if (s != null) return s.Assigned ? (s.DisplayName ?? "") : "";
            return Convert.ToString(a) ?? "";
        }

        internal static string Status(ClashResultStatus s)
        {
            switch (s)
            {
                case ClashResultStatus.Active: return "active";
                case ClashResultStatus.Reviewed: return "reviewed";
                case ClashResultStatus.Approved: return "approved";
                case ClashResultStatus.Resolved: return "resolved";
                default: return "new";
            }
        }

        internal static bool ParseStatus(string s, out ClashResultStatus st)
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

        internal static string Iso(object v)
        {
            if (v is DateTime) return ((DateTime)v).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture);
            return null;
        }

        /// <summary>Resuelto por / fecha / prioridad (por reflexión: no existen en todas las versiones de la API).</summary>
        internal static string ResolvedBy(ClashResult r) { return Who(Get(r, "ResolvedBy")); }
        internal static string ResolvedDate(ClashResult r) { return Iso(Get(r, "ResolvedTime")); }
        internal static int? Priority(ClashResult r)
        {
            object v = Get(r, "Priority");
            if (v is int) return (int)v;
            return null;
        }
        internal static bool SetPriority(DocumentClashTests data, ClashResult r, int value)
        {
            try
            {
                MethodInfo m = data.GetType().GetMethod("TestsEditResultPriority");
                if (m == null) return false;
                m.Invoke(data, new object[] { r, value });
                return true;
            }
            catch { return false; }
        }
        /// <summary>Texto de un comentario sin el prefijo «[R5] » que agrega la plataforma.</summary>
        internal static string Plain(string body)
        {
            body = (body ?? "").Trim();
            System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(body, @"^\[R\d+\]\s*");
            return m.Success ? body.Substring(m.Length).Trim() : body;
        }

        internal static object Get(object o, string prop)
        {
            if (o == null) return null;
            try
            {
                PropertyInfo p = o.GetType().GetProperty(prop);
                return p != null ? p.GetValue(o, null) : null;
            }
            catch { return null; }
        }

        private static void PutIf(Dictionary<string, object> d, string k, string v)
        {
            if (!string.IsNullOrEmpty(v)) d[k] = v;
        }

        /// <summary>Elemento de un clash (el geométrico y su elemento «dueño» con Element ID).</summary>
        internal static Dictionary<string, object> Item(ModelItem it)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            if (it == null) { d["id"] = ""; d["path"] = new string[0]; d["properties"] = new object[0]; return d; }
            // ruta desde el archivo hasta el elemento
            List<string> path = new List<string>();
            for (ModelItem a = it; a != null; a = a.Parent) path.Insert(0, a.DisplayName ?? "");
            // elemento dueño: el primer antecesor (o él mismo) con Element ID
            ModelItem owner = null;
            string elementId = null;
            for (ModelItem a = it; a != null && a.Parent != null; a = a.Parent)
            {
                elementId = ExportGlbPlugin.ElementIdOf(a);
                if (elementId != null) { owner = a; break; }
            }
            ModelItem named = owner ?? it;
            // GUID: el del nodo más cercano que lo tenga (el mismo que usa el GLB para separar subelementos de un
            // grupo con un solo Element ID); único entre archivos, a diferencia del Element ID
            string guid = null;
            for (ModelItem a = it; a != null; a = a.Parent)
                if (a.InstanceGuid != Guid.Empty) { guid = a.InstanceGuid.ToString(); break; }

            string layer = ExportGlbPlugin.Prop(it, "Item", "Layer") ?? ExportGlbPlugin.Prop(it, "Elemento", "Capa");
            string category = ExportGlbPlugin.Prop(named, "Element", "Category") ?? ExportGlbPlugin.Prop(named, "Elemento", "Categoría");
            string family = ExportGlbPlugin.Prop(named, "Element", "Family") ?? ExportGlbPlugin.Prop(named, "Elemento", "Familia");
            string type = ExportGlbPlugin.Prop(named, "Element", "Type") ?? ExportGlbPlugin.Prop(named, "Elemento", "Tipo");
            string level = ExportGlbPlugin.Prop(named, "Element", "Level") ?? ExportGlbPlugin.Prop(named, "Elemento", "Nivel");
            string source = ExportGlbPlugin.Prop(it, "Item", "Source File") ?? ExportGlbPlugin.Prop(it, "Elemento", "Archivo de origen");
            string material = ExportGlbPlugin.Prop(it, "Item", "Material") ?? ExportGlbPlugin.Prop(it, "Elemento", "Material");

            d["id"] = elementId ?? guid ?? (named.DisplayName ?? "");
            PutIf(d, "guid", guid);
            PutIf(d, "elementId", elementId);
            PutIf(d, "layer", layer);
            PutIf(d, "itemName", named.DisplayName);
            PutIf(d, "itemType", named.ClassDisplayName);
            PutIf(d, "category", category);
            PutIf(d, "material", material);
            d["path"] = path.ToArray();
            List<Dictionary<string, object>> props = new List<Dictionary<string, object>>();
            string[,] pairs = { { "Element ID", elementId }, { "Category", category }, { "Family", family }, { "Type", type }, { "Level", level }, { "Layer", layer }, { "Source File", source } };
            for (int i = 0; i < pairs.GetLength(0); i++)
                if (!string.IsNullOrEmpty(pairs[i, 1]))
                {
                    Dictionary<string, object> p = new Dictionary<string, object>();
                    p["name"] = pairs[i, 0]; p["value"] = pairs[i, 1];
                    props.Add(p);
                }
            d["properties"] = props;
            return d;
        }

        /// <summary>Una interferencia en el formato de la plataforma (mismos campos que el lector de XML).</summary>
        internal static Dictionary<string, object> Result(Row row, double scale, object grid, int seq)
        {
            ClashResult r = row.Result;
            Dictionary<string, object> d = new Dictionary<string, object>();
            string g = r.Guid.ToString();
            d["id"] = g;
            d["guid"] = g;
            d["name"] = r.DisplayName ?? "";
            d["status"] = Status(r.Status);
            d["distance"] = Math.Round(r.Distance * scale, 6);
            string created = r.CreatedTime.HasValue ? Iso(r.CreatedTime.Value) : null;
            d["foundDate"] = created ?? "";
            PutIf(d, "createdDate", created);
            PutIf(d, "approvedBy", Who(r.ApprovedBy));
            PutIf(d, "approvedDate", r.ApprovedTime.HasValue ? Iso(r.ApprovedTime.Value) : null);
            PutIf(d, "assignedTo", Who(r.AssignedTo));
            PutIf(d, "description", r.Description);
            PutIf(d, "resolvedBy", ResolvedBy(r));
            PutIf(d, "resolvedDate", ResolvedDate(r));
            int? pr = Priority(r);
            if (pr.HasValue) d["priority"] = pr.Value;
            PutIf(d, "clashGroup", row.Group);
            d["testName"] = row.Test.DisplayName;
            d["seq"] = seq;
            Point3D c = r.Center;
            Dictionary<string, object> cp = new Dictionary<string, object>();
            cp["x"] = Math.Round(c.X * scale, 6); cp["y"] = Math.Round(c.Y * scale, 6); cp["z"] = Math.Round(c.Z * scale, 6);
            d["clashPoint"] = cp;
            PutIf(d, "gridLocation", GridLocation(grid, c));
            d["item1"] = Item(r.Item1);
            d["item2"] = Item(r.Item2);
            List<Dictionary<string, object>> cs = new List<Dictionary<string, object>>();
            int n = 0;
            if (r.Comments != null)
                foreach (Comment cm in r.Comments)
                {
                    Dictionary<string, object> x = new Dictionary<string, object>();
                    x["id"] = "nw-" + (++n);
                    x["author"] = Who(Get(cm, "Author"));
                    x["date"] = Iso(Get(cm, "CreationDate")) ?? "";
                    x["body"] = cm.Body ?? "";
                    cs.Add(x);
                }
            d["comments"] = cs;
            return d;
        }

        /// <summary>Intersección de rejilla más cercana, como en el reporte de Navisworks: «C-3 : NIVEL 1».</summary>
        internal static string GridLocation(object grid, Point3D p)
        {
            if (grid == null) return null;
            try
            {
                MethodInfo m = grid.GetType().GetMethod("ClosestIntersection", new Type[] { typeof(Point3D) });
                object gi = m != null ? m.Invoke(grid, new object[] { p }) : null;
                if (gi == null) return null;
                string name = Convert.ToString(Get(gi, "DisplayName"));
                string level = Convert.ToString(Get(Get(gi, "Level"), "DisplayName"));
                return string.IsNullOrEmpty(level) ? name : name + " : " + level;
            }
            catch { return null; }
        }

        internal static object ActiveGrid(Document doc)
        {
            try { return Get(Get(doc, "Grids"), "ActiveSystem"); } catch { return null; }
        }

        // ------------------------------------------------------------------ vista y capturas
        /// <summary>Lleva la vista a la interferencia: selecciona sus dos elementos (rojo / verde) y usa su punto de vista.</summary>
        internal static void Show(Document doc, ClashResult r, bool colors)
        {
            ModelItemCollection sel = new ModelItemCollection();
            if (r.Item1 != null) sel.Add(r.Item1);
            if (r.Item2 != null) sel.Add(r.Item2);
            try { doc.Models.ResetAllTemporaryMaterials(); } catch { }
            if (colors)
            {
                try
                {
                    if (r.Item1 != null) { ModelItemCollection a = new ModelItemCollection(); a.Add(r.Item1); doc.Models.OverrideTemporaryColor(a, NwColor.Red); }
                    if (r.Item2 != null) { ModelItemCollection b = new ModelItemCollection(); b.Add(r.Item2); doc.Models.OverrideTemporaryColor(b, NwColor.Green); }
                }
                catch { }
            }
            doc.CurrentSelection.CopyFrom(sel);
            Viewpoint vp = Get(r, "Viewpoint") as Viewpoint;
            bool done = false;
            if (vp != null) try { doc.CurrentViewpoint.CopyFrom(vp); done = true; } catch { }
            if (!done) Invoke(doc.ActiveView, "FocusOnCurrentSelection");
        }

        /// <summary>
        /// Encuadre de la captura igual que en la plataforma: centro en la zona donde se cruzan los dos elementos,
        /// caja de 2.5–10 m (o 4 m en el punto de choque) y cámara en isométrico (+X, −Y, arriba) con 50° de campo.
        /// </summary>
        /// <summary>Capturas: todo el modelo atenuado (gris translúcido) una sola vez antes de las fotos.</summary>
        internal static void GhostAll(Document doc)
        {
            try { doc.Models.ResetAllTemporaryMaterials(); } catch { }
            ModelItemCollection all = new ModelItemCollection();
            foreach (ModelItem r in doc.Models.RootItems) all.Add(r);
            try { doc.Models.OverrideTemporaryColor(all, new NwColor(0.75, 0.78, 0.82)); } catch { }
            try { doc.Models.OverrideTemporaryTransparency(all, 0.85); } catch { }
        }

        /// <summary>Capturas: elemento 1 rojo y elemento 2 verde, opacos (o de vuelta a atenuado con on = false). Sin selección azul.</summary>
        internal static void PaintClash(Document doc, ClashResult r, bool on)
        {
            ModelItemCollection a = new ModelItemCollection(), b = new ModelItemCollection();
            if (r.Item1 != null) a.Add(r.Item1);
            if (r.Item2 != null) b.Add(r.Item2);
            NwColor ghost = new NwColor(0.75, 0.78, 0.82);
            try
            {
                if (a.Count > 0) { doc.Models.OverrideTemporaryColor(a, on ? new NwColor(0.94, 0.27, 0.27) : ghost); doc.Models.OverrideTemporaryTransparency(a, on ? 0.0 : 0.85); }
                if (b.Count > 0) { doc.Models.OverrideTemporaryColor(b, on ? new NwColor(0.13, 0.77, 0.37) : ghost); doc.Models.OverrideTemporaryTransparency(b, on ? 0.0 : 0.85); }
            }
            catch { }
            try { doc.CurrentSelection.Clear(); } catch { }
        }

        internal static void FrameLikePlatform(Document doc, ClashResult r)
        {
            double toM = UnitConversion.ScaleFactor(doc.Units, Units.Meters);
            double fromM = 1.0 / toM;
            BoundingBox3D a = null, b = null;
            try { if (r.Item1 != null) a = r.Item1.BoundingBox(); } catch { }
            try { if (r.Item2 != null) b = r.Item2.BoundingBox(); } catch { }
            Point3D p = null;
            try { p = r.Center; } catch { }
            double cx, cy, cz, sM;
            Func<BoundingBox3D, double> size = delegate (BoundingBox3D bx) { return Math.Max(bx.Max.X - bx.Min.X, Math.Max(bx.Max.Y - bx.Min.Y, bx.Max.Z - bx.Min.Z)) * toM; };
            double ix0 = 0, iy0 = 0, iz0 = 0, ix1 = -1, iy1 = -1, iz1 = -1;
            if (a != null && b != null && !a.IsEmpty && !b.IsEmpty)
            {
                ix0 = Math.Max(a.Min.X, b.Min.X); iy0 = Math.Max(a.Min.Y, b.Min.Y); iz0 = Math.Max(a.Min.Z, b.Min.Z);
                ix1 = Math.Min(a.Max.X, b.Max.X); iy1 = Math.Min(a.Max.Y, b.Max.Y); iz1 = Math.Min(a.Max.Z, b.Max.Z);
            }
            if (ix1 >= ix0 && iy1 >= iy0 && iz1 >= iz0)
            {
                cx = (ix0 + ix1) / 2; cy = (iy0 + iy1) / 2; cz = (iz0 + iz1) / 2;
                double si = Math.Max(ix1 - ix0, Math.Max(iy1 - iy0, iz1 - iz0)) * toM;
                sM = Math.Min(10, Math.Max(2.5, si * 2));
            }
            else if (p != null) { cx = p.X; cy = p.Y; cz = p.Z; sM = 4; }
            else if (a != null || b != null)
            {
                BoundingBox3D u = a ?? b;
                cx = (u.Min.X + u.Max.X) / 2; cy = (u.Min.Y + u.Max.Y) / 2; cz = (u.Min.Z + u.Max.Z) / 2;
                sM = Math.Min(10, Math.Max(2.5, Math.Min(a != null ? size(a) : double.MaxValue, b != null ? size(b) : double.MaxValue)));
            }
            else return;
            // mismo cálculo que Viewer3D.fitBox(box, 1.25) con fov 50°
            double rM = Math.Max(Math.Sqrt(3) * sM / 2, 0.5) * 1.25;
            double distM = rM / Math.Sin(25.0 * Math.PI / 180.0);
            double dx = 1, dy = -1, dz = 0.8, dl = Math.Sqrt(dx * dx + dy * dy + dz * dz);
            double d = distM * fromM;
            Viewpoint vp = doc.CurrentViewpoint.CreateCopy();
            try { vp.Projection = ViewpointProjection.Perspective; } catch { }
            // distancia según el campo de visión real de la vista de Navisworks (el lado más angosto)
            try
            {
                double hf = vp.HeightField;
                if (hf > 0.1 && hf < 3.0) d = rM / Math.Sin(Math.Min(hf, 50.0 * Math.PI / 180.0) / 2) * fromM;
            }
            catch { }
            vp.Position = new Point3D(cx + dx / dl * d, cy + dy / dl * d, cz + dz / dl * d);
            vp.PointAt(new Point3D(cx, cy, cz));
            try { vp.AlignUp(new Vector3D(0, 0, 1)); } catch { }
            doc.CurrentViewpoint.CopyFrom(vp);
        }

        private static object Invoke(object o, string method, params object[] args)
        {
            if (o == null) return null;
            try
            {
                foreach (MethodInfo m in o.GetType().GetMethods())
                    if (m.Name == method && m.GetParameters().Length == args.Length) return m.Invoke(o, args);
            }
            catch { }
            return null;
        }

        /// <summary>Captura JPG de la vista actual (null si la API no la permite en esta versión).</summary>
        internal static string SnapshotError;

        /// <summary>Captura de la vista actual en JPG (w×h). 1) View.GenerateImage; 2) exportador de imagen de Navisworks (COM).</summary>
        internal static byte[] Snapshot(Document doc, int w, int h)
        {
            System.Drawing.Bitmap bmp = null;
            string err = null;
            try
            {
                object view = doc.ActiveView;
                Type styleT = typeof(Document).Assembly.GetType("Autodesk.Navisworks.Api.ImageGenerationStyle");
                if (view != null && styleT != null)
                {
                    object style;
                    try { style = Enum.Parse(styleT, "ScenePlusOverlay"); } catch { style = Enum.Parse(styleT, "Scene"); }
                    MethodInfo gi = view.GetType().GetMethod("GenerateImage", new Type[] { styleT, typeof(int), typeof(int) });
                    if (gi != null)
                        try { bmp = gi.Invoke(view, new object[] { style, w, h }) as System.Drawing.Bitmap; }
                        catch (Exception ex) { err = "GenerateImage: " + (ex.InnerException ?? ex).Message; }
                    else err = "GenerateImage no disponible";
                }
                if (bmp == null && view != null)
                {
                    MethodInfo gt = view.GetType().GetMethod("GenerateThumbnail", new Type[] { typeof(int), typeof(int) });
                    if (gt != null)
                        try { bmp = gt.Invoke(view, new object[] { w, h }) as System.Drawing.Bitmap; }
                        catch (Exception ex) { err = (err != null ? err + " · " : "") + "GenerateThumbnail: " + (ex.InnerException ?? ex).Message; }
                }
                if (bmp == null) bmp = ComImage(w, h, ref err);
                if (bmp == null) { SnapshotError = err ?? "sin imagen"; return null; }
                using (MemoryStream ms = new MemoryStream())
                {
                    System.Drawing.Imaging.ImageCodecInfo jpg = null;
                    foreach (System.Drawing.Imaging.ImageCodecInfo c in System.Drawing.Imaging.ImageCodecInfo.GetImageEncoders())
                        if (c.MimeType == "image/jpeg") jpg = c;
                    System.Drawing.Imaging.EncoderParameters ep = new System.Drawing.Imaging.EncoderParameters(1);
                    ep.Param[0] = new System.Drawing.Imaging.EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 82L);
                    if (jpg != null) bmp.Save(ms, jpg, ep); else bmp.Save(ms, System.Drawing.Imaging.ImageFormat.Jpeg);
                    return ms.ToArray();
                }
            }
            catch (Exception ex) { SnapshotError = ex.Message; return null; }
            finally { if (bmp != null) bmp.Dispose(); }
        }

        /// <summary>Respaldo: el exportador de imagen integrado de Navisworks («lcodpimage») y se ajusta a w×h.</summary>
        private static System.Drawing.Bitmap ComImage(int w, int h, ref string err)
        {
            string tmp = Path.Combine(Path.GetTempPath(), "blg_captura_" + Guid.NewGuid().ToString("N") + ".png");
            try
            {
                Autodesk.Navisworks.Api.Interop.ComApi.InwOpState10 state = Autodesk.Navisworks.Api.ComApi.ComApiBridge.State;
                Autodesk.Navisworks.Api.Interop.ComApi.InwOaPropertyVec opts = state.GetIOPluginOptions("lcodpimage");
                foreach (Autodesk.Navisworks.Api.Interop.ComApi.InwOaProperty opt in opts.Properties())
                    if (opt.name == "export.image.format") opt.value = "lcodpexpng";
                state.DriveIOPlugin("lcodpimage", tmp, opts);
                if (!File.Exists(tmp)) { err = (err != null ? err + " · " : "") + "exportador de imagen sin archivo"; return null; }
                System.Drawing.Bitmap res = new System.Drawing.Bitmap(w, h);
                using (System.Drawing.Image src = System.Drawing.Image.FromFile(tmp))
                using (System.Drawing.Graphics g = System.Drawing.Graphics.FromImage(res))
                {
                    g.Clear(System.Drawing.Color.Black);
                    g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                    double k = Math.Min((double)w / src.Width, (double)h / src.Height);
                    int dw = (int)(src.Width * k), dh = (int)(src.Height * k);
                    g.DrawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
                }
                return res;
            }
            catch (Exception ex) { err = (err != null ? err + " · " : "") + "exportador de imagen: " + ex.Message; return null; }
            finally { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } }
        }

        /// <summary>Todas las interferencias del modelo por llave y por «test / nombre».</summary>
        internal static void Index(Document doc, Dictionary<string, Row> byKey, Dictionary<string, Row> byName)
        {
            foreach (ClashTest t in Tests(doc))
                foreach (Row row in Results(t))
                {
                    string k = Key(row.Result);
                    if (!byKey.ContainsKey(k)) byKey[k] = row;
                    string n = (t.DisplayName + "|" + row.Result.DisplayName).ToLowerInvariant();
                    if (!byName.ContainsKey(n)) byName[n] = row;
                }
        }
    }

    // ====================================================================== Publicar ronda
    internal static class PublishRound
    {
        private const string T = "BIM Loading · Publicar ronda";

        private class Options
        {
            public string ProjectId, ProjectName, Name, Notes;
            public int Number; // número de la ronda dentro del test (R1, R2…) para SeqTest
            public ClashTest SeqTest;
            public string IntoRoundId, IntoRoundLabel; // actualizar una ronda existente (null = ronda nueva)
            public List<ClashTest> Tests = new List<ClashTest>();
            public Dictionary<ClashTest, string> As = new Dictionary<ClashTest, string>(); // test de Navisworks → test de la plataforma
            public int Images; // 0 todas, 1 solo New/Active, 2 ninguna
            public bool Glb;
            public List<ModelItem> Roots; // null = todos
            public bool Separate;
            public bool ReusePrev; // usar los modelos de la ronda anterior (sin exportar)
            public List<Dictionary<string, object>> ReuseRest; // exportar solo los marcados y conservar estos de la ronda anterior
            public double Cell = 0.01;
        }

        internal static int Run()
        {
            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
            if (doc == null || doc.IsClear) { MessageBox.Show("Abre primero un modelo en Navisworks.", T); return 0; }
            List<ClashTest> tests = NavClash.Tests(doc);
            if (tests.Count == 0) { MessageBox.Show("Este modelo no tiene tests en Clash Detective.\nCrea y ejecuta los tests antes de publicar.", T, MessageBoxButtons.OK, MessageBoxIcon.Information); return 0; }

            Dictionary<string, object> pr;
            try { pr = Api.Call("projects", null); }
            catch (OperationCanceledException) { return 0; }
            catch (Exception ex) { MessageBox.Show("No se pudo conectar con la plataforma:\n" + ex.Message, T, MessageBoxButtons.OK, MessageBoxIcon.Error); return 0; }
            List<Dictionary<string, object>> projects = new List<Dictionary<string, object>>();
            foreach (Dictionary<string, object> p in Api.List(pr, "projects"))
            {
                string role = Api.Str(p, "role");
                if (role == "admin" || role == "operativo") projects.Add(p);
            }
            if (projects.Count == 0) { MessageBox.Show("Tu cuenta (" + Api.Email + ") no es Administrador u Operativo en ningún proyecto de la plataforma.", T, MessageBoxButtons.OK, MessageBoxIcon.Warning); return 0; }

            Options o = Ask(doc, tests, projects);
            if (o == null) return 0;
            if (!AskModels(doc, o)) return 0;
            PlatformLink.SetLink(o.ProjectId);
            string result = null;
            Progress prog = Autodesk.Navisworks.Api.Application.BeginProgress(T, "Leyendo Clash Detective…");
            string roundId = null;
            Viewpoint saved = null;
            try { saved = doc.CurrentViewpoint.CreateCopy(); } catch { }
            string tmpDir = Path.Combine(Path.GetTempPath(), "BIMLoading_publicar_" + Guid.NewGuid().ToString("N"));
            try
            {
                double scale = UnitConversion.ScaleFactor(doc.Units, Units.Meters);
                object grid = NavClash.ActiveGrid(doc);
                string batch = DateTime.Now.ToString("yyyyMMdd_HHmmss");
                NavClash.SnapshotError = null;
                List<NavClash.Row> rows = new List<NavClash.Row>();
                foreach (ClashTest t in o.Tests) rows.AddRange(NavClash.Results(t));

                // 1) modelos GLB primero (mismas coordenadas que los clashes)
                //    · «ronda anterior»: se reutilizan sus GLB, sin exportar nada
                //    · exportar: los modelos elegidos, juntos en un GLB o uno por modelo
                List<Dictionary<string, object>> models = new List<Dictionary<string, object>>();
                List<System.Threading.Tasks.Task> glbUploads = new List<System.Threading.Tasks.Task>();
                if (o.Glb) Api.Token(true);
                string glbReport = null;
                int reusedGlb = 0, exportedGlb = 0;
                if (o.ReusePrev)
                {
                    int pn;
                    models = GlbCache.PreviousModels(o.ProjectId, out pn) ?? new List<Dictionary<string, object>>();
                    reusedGlb = models.Count;
                }
                else if (o.Glb)
                {
                    List<List<ModelItem>> groups = new List<List<ModelItem>>();
                    List<ModelItem> chosen = o.Roots;
                    if (chosen == null) { chosen = new List<ModelItem>(); foreach (ModelItem r in doc.Models.RootItems) chosen.Add(r); }
                    if (o.ReuseRest != null) { models.AddRange(o.ReuseRest); reusedGlb += o.ReuseRest.Count; }
                    if (o.Separate) foreach (ModelItem r in chosen) groups.Add(new List<ModelItem> { r });
                    else groups.Add(chosen);
                    string stem = Safe(string.IsNullOrEmpty(doc.FileName) ? "Modelo" : Path.GetFileNameWithoutExtension(doc.FileName));
                    for (int gi = 0; gi < groups.Count; gi++)
                    {
                        List<ModelItem> grp = groups[gi];
                        Directory.CreateDirectory(tmpDir);
                        string name = o.Separate || grp.Count == 1 ? ExportGlbPlugin.ModelName(doc, grp[0]) : stem;
                        string rep;
                        prog.Update(0.02);
                        List<string> files = ExportGlbPlugin.ExportForPublish(doc, Path.Combine(tmpDir, name + ".glb"), o.Cell, grp.Count == chosen.Count && o.Roots == null ? null : grp, false, prog, out rep);
                        if (files == null) throw new OperationCanceledException();
                        glbReport = rep;
                        List<Dictionary<string, object>> made = new List<Dictionary<string, object>>();
                        foreach (string f in files)
                        {
                            FileInfo fi = new FileInfo(f);
                            Dictionary<string, object> m = new Dictionary<string, object>();
                            m["name"] = fi.Name; m["format"] = "glb"; m["size"] = fi.Length; m["discipline"] = null; m["archive_path"] = null;
                            if (fi.Length <= 50L * 1048576)
                            {
                                string path = o.ProjectId + "/rondas/navisworks_" + batch + "/" + Safe(fi.Name);
                                byte[] bytes = File.ReadAllBytes(f);
                                // se sube en segundo plano mientras se exporta el siguiente modelo
                                glbUploads.Add(System.Threading.Tasks.Task.Run(delegate { Api.Upload("models", path, bytes, "application/octet-stream"); }));
                                m["storage_path"] = path;
                            }
                            else m["storage_path"] = null;
                            made.Add(m);
                        }
                        models.AddRange(made);
                        exportedGlb += made.Count;
                    }
                }

                // 2) interferencias (+ capturas)
                List<Dictionary<string, object>> results = new List<Dictionary<string, object>>();
                int shots = 0, seq = 0;
                bool ghosted = false;
                // las capturas se suben en paralelo (4 a la vez) mientras Navisworks toma la siguiente
                if (o.Images != 2) Api.Token(true);
                System.Threading.SemaphoreSlim gate = new System.Threading.SemaphoreSlim(4);
                List<System.Threading.Tasks.Task> uploads = new List<System.Threading.Tasks.Task>();
                Dictionary<ClashTest, int> seqByTest = new Dictionary<ClashTest, int>();
                for (int i = 0; i < rows.Count; i++)
                {
                    NavClash.Row row = rows[i];
                    int s; seqByTest.TryGetValue(row.Test, out s); seqByTest[row.Test] = s + 1; seq = s;
                    Dictionary<string, object> d = NavClash.Result(row, scale, grid, seq);
                    bool shoot = o.Images == 0 || (o.Images == 1 && (row.Result.Status == ClashResultStatus.New || row.Result.Status == ClashResultStatus.Active));
                    if (shoot)
                    {
                        // misma vista que el modelo de la plataforma: resto atenuado, elemento 1 rojo, elemento 2 verde, cámara cerca
                        if (!ghosted) { NavClash.GhostAll(doc); ghosted = true; }
                        NavClash.PaintClash(doc, row.Result, true);
                        try { NavClash.FrameLikePlatform(doc, row.Result); } catch { }
                        byte[] jpg = NavClash.Snapshot(doc, 960, 640);
                        NavClash.PaintClash(doc, row.Result, false);
                        if (jpg != null)
                        {
                            string path = o.ProjectId + "/navisworks/" + batch + "/" + i + ".jpg";
                            byte[] data = jpg;
                            gate.Wait();
                            uploads.Add(System.Threading.Tasks.Task.Run(delegate { try { Api.Upload("clash-images", path, data, "image/jpeg"); } finally { gate.Release(); } }));
                            d["imagePath"] = path;
                            d["hasCustomImage"] = true;
                            shots++;
                        }
                    }
                    string asName; if (o.As.TryGetValue(row.Test, out asName)) d["testName"] = asName;
                    results.Add(d);
                    if (!prog.Update(0.45 * (i + 1) / Math.Max(1, rows.Count))) throw new OperationCanceledException();
                }
                try { doc.Models.ResetAllTemporaryMaterials(); doc.CurrentSelection.Clear(); } catch { }
                if (saved != null) try { doc.CurrentViewpoint.CopyFrom(saved); } catch { }
                try { System.Threading.Tasks.Task.WaitAll(uploads.ToArray()); }
                catch (AggregateException ae) { throw new Exception("No se pudieron subir las capturas: " + ae.InnerException.Message); }

                try { System.Threading.Tasks.Task.WaitAll(glbUploads.ToArray()); }
                catch (AggregateException ae) { throw new Exception("No se pudo subir el modelo GLB: " + ae.InnerException.Message); }

                // 3) ronda en la plataforma (por partes)
                prog.Update(0.9);
                Dictionary<string, object> begin = new Dictionary<string, object>();
                begin["project_id"] = o.ProjectId;
                begin["name"] = o.Name;
                begin["notes"] = o.Notes;
                begin["issued_at"] = DateTime.Now.ToString("yyyy-MM-dd");
                begin["models"] = models;
                bool replace = o.IntoRoundId != null;
                if (replace) begin["into_round_id"] = o.IntoRoundId;
                List<Dictionary<string, object>> tmeta = new List<Dictionary<string, object>>();
                foreach (ClashTest t in o.Tests)
                {
                    Dictionary<string, object> m = new Dictionary<string, object>();
                    string asT; m["name"] = o.As.TryGetValue(t, out asT) ? asT : t.DisplayName;
                    if (!replace && t == o.SeqTest && o.Number > 0) m["seq"] = o.Number; // los demás tests toman su siguiente número
                    m["testType"] = t.TestType.ToString();
                    m["tolerance"] = Math.Round(t.Tolerance * scale, 6);
                    m["units"] = "m";
                    m["status"] = Convert.ToString(t.Status);
                    tmeta.Add(m);
                }
                begin["tests"] = tmeta;
                Dictionary<string, object> rb = Api.Call("publish_begin", begin);
                Dictionary<string, object> round = Api.Obj(rb, "round");
                roundId = Api.Str(round, "id");
                for (int i = 0; i < results.Count; i += 500)
                {
                    Dictionary<string, object> ap = new Dictionary<string, object>();
                    ap["project_id"] = o.ProjectId;
                    ap["round_id"] = roundId;
                    if (replace) ap["replace"] = true;
                    ap["results"] = results.GetRange(i, Math.Min(500, results.Count - i));
                    Api.Call("publish_append", ap);
                    if (!prog.Update(0.9 + 0.08 * (i + 500) / Math.Max(1, results.Count))) throw new OperationCanceledException();
                }
                Dictionary<string, object> cm = new Dictionary<string, object>();
                cm["project_id"] = o.ProjectId;
                cm["round_id"] = roundId;
                if (replace)
                {
                    cm["replace"] = true;
                    cm["name"] = o.Name; // nombre personalizado: renombra la ronda que se actualiza
                    if (models.Count > 0) cm["models"] = models; // sin modelo: la ronda conserva los suyos
                }
                Dictionary<string, object> rc = Api.Call("publish_commit", cm);
                roundId = null; // ya no se debe borrar

                StringBuilder sb = new StringBuilder();
                if (replace) sb.AppendLine("Ronda R" + Api.Str(round, "number") + " «" + Api.Str(round, "name") + "» actualizada en «" + o.ProjectName + "» (se sustituyeron los tests publicados; los demás tests de la ronda no cambiaron).");
                else sb.AppendLine("Ronda «" + o.Name + "» publicada en «" + o.ProjectName + "»" + (o.SeqTest != null ? " como R" + o.Number + " del test «" + (o.As.ContainsKey(o.SeqTest) ? o.As[o.SeqTest] : o.SeqTest.DisplayName) + "»" : "") + ".");
                sb.AppendLine();
                sb.AppendLine("Interferencias: " + Api.Str(rc, "total"));
                sb.AppendLine("  · Nuevas: " + Api.Str(rc, "new_keys"));
                sb.AppendLine("  · Persistentes (de rondas anteriores): " + Api.Str(rc, "persistent"));
                sb.AppendLine("  · Reabiertas (estaban resueltas): " + Api.Str(rc, "reopened"));
                sb.AppendLine("Capturas subidas: " + shots + (shots == 0 && o.Images != 2 && NavClash.SnapshotError != null ? "  (no se pudo capturar: " + NavClash.SnapshotError + ")" : ""));
                if (o.Glb || o.ReusePrev)
                {
                    sb.AppendLine("Modelo GLB: " + models.Count + " archivo(s)" + (reusedGlb > 0 ? " · " + reusedGlb + " reutilizado(s) sin exportar (no cambiaron)" : "") + (exportedGlb > 0 ? " · " + exportedGlb + " exportado(s)" : ""));
                    foreach (Dictionary<string, object> m in models)
                        sb.AppendLine("  · " + m["name"] + " — " + (Convert.ToDouble(m["size"]) / 1048576.0).ToString("0.0", CultureInfo.InvariantCulture) + " MB" + (m["storage_path"] == null ? " (más de 50 MB: no se subió)" : ""));
                }
                sb.AppendLine();
                sb.Append("¿Abrir la ronda en la plataforma?");
                result = Api.Str(rc, "url");
                Autodesk.Navisworks.Api.Application.EndProgress();
                prog = null;
                if (MessageBox.Show(sb.ToString(), T, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes && result != null) PlatformLink.Launch(result);
                CoordPane.RefreshIfOpen();
            }
            catch (Exception ex)
            {
                if (prog != null) { Autodesk.Navisworks.Api.Application.EndProgress(); prog = null; }
                if (roundId != null)
                    try
                    {
                        Dictionary<string, object> ab = new Dictionary<string, object>();
                        ab["project_id"] = o.ProjectId; ab["round_id"] = roundId;
                        if (o.IntoRoundId != null) ab["replace"] = true; // solo se quita lo nuevo: la ronda queda como estaba
                        Api.Call("publish_abort", ab);
                    }
                    catch { }
                if (!(ex is OperationCanceledException))
                    MessageBox.Show("No se pudo publicar la ronda:\n" + ex.Message + (o.IntoRoundId != null ? "\n\nLa ronda existente quedó como estaba." : "\n\nNo quedó ninguna ronda a medias en la plataforma."), T, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            finally
            {
                if (prog != null) Autodesk.Navisworks.Api.Application.EndProgress();
                try { doc.Models.ResetAllTemporaryMaterials(); } catch { }
                if (saved != null) try { doc.CurrentViewpoint.CopyFrom(saved); } catch { }
                try { if (Directory.Exists(tmpDir)) Directory.Delete(tmpDir, true); } catch { }
            }
            return 0;
        }

        private static string Safe(string s)
        {
            StringBuilder b = new StringBuilder();
            foreach (char c in s) b.Append(char.IsLetterOrDigit(c) && c < 128 || c == '.' || c == '-' || c == '_' ? c : '_');
            return b.ToString();
        }

        /// <summary>Paso 2: ¿reutilizar los modelos GLB que ya están en la plataforma? Si no, cuáles exportar y cómo.</summary>
        /// <summary>Por ahora no se pregunta por los modelos: se publica sin modelo (true = volver a preguntar).</summary>
        private const bool AskForModels = false;

        private static bool AskModels(Document doc, Options o)
        {
            if (!AskForModels) { o.Glb = false; o.ReusePrev = false; o.ReuseRest = null; return true; }
            int prevNum;
            DateTime prevAt = DateTime.MinValue;
            List<Dictionary<string, object>> prev = null;
            try { prev = GlbCache.PreviousModels(o.ProjectId, out prevNum, out prevAt); }
            catch (OperationCanceledException) { return false; }
            catch { prevNum = 0; }
            if (prev != null)
            {
                StringBuilder sb = new StringBuilder();
                sb.AppendLine("La ronda R" + prevNum + " ya tiene " + prev.Count + " modelo(s) GLB en la plataforma:");
                foreach (Dictionary<string, object> m in prev) sb.AppendLine("  · " + Api.Str(m, "name"));
                sb.AppendLine();
                sb.AppendLine("¿Reutilizar estos modelos en la nueva ronda?");
                sb.AppendLine();
                sb.AppendLine("Sí  = reutilizarlos (no se exporta nada: inmediato)");
                sb.Append("No = exportar ahora (puedes exportar solo los modelos actualizados)");
                DialogResult r = MessageBox.Show(sb.ToString(), T + " · Modelos", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
                if (r == DialogResult.Cancel) return false;
                if (r == DialogResult.Yes) { o.ReusePrev = true; o.Glb = false; return true; }
            }

            // exportar: modelos, juntos o por separado, y calidad
            Form f = new Form();
            f.Text = T + " · Exportar modelos GLB";
            f.FormBorderStyle = FormBorderStyle.FixedDialog; f.StartPosition = FormStartPosition.CenterScreen;
            f.MinimizeBox = false; f.MaximizeBox = false;
            f.Font = new System.Drawing.Font("Segoe UI", 9f);
            int y = 12;
            Label l1 = new Label(); l1.SetBounds(16, y, 528, 34);
            l1.Text = "Primero se exportan y suben los modelos (mismas coordenadas que los clashes); después las interferencias con sus capturas."; y += 40;
            Label lm = new Label(); lm.Text = "Modelos a exportar (lo OCULTO en Navisworks no se exporta)"; lm.SetBounds(16, y, 528, 18); y += 20;
            int nModels = 0;
            foreach (ModelItem r in doc.Models.RootItems) nModels++;
            int lh = Math.Min(160, Math.Max(40, nModels * 17 + 6));
            CheckedListBox cml; RadioButton mTog, mSep;
            ExportGlbPlugin.ModelPicker(doc, f, 16, y, 528, lh, out cml, out mTog, out mSep);
            y += lh + 62;

            // solo los actualizados: los demás GLB se conservan de la ronda anterior (si estaba exportada por modelo)
            List<ModelItem> allRoots = new List<ModelItem>();
            foreach (ModelItem r in doc.Models.RootItems) allRoots.Add(r);
            Dictionary<string, int> rootByBase = new Dictionary<string, int>();
            for (int i = 0; i < allRoots.Count; i++) rootByBase[GlbCache.BaseOf(ExportGlbPlugin.ModelName(doc, allRoots[i]) + ".glb")] = i;
            bool canReuse = prev != null && prev.Count > 0;
            if (canReuse) foreach (Dictionary<string, object> m in prev) if (!rootByBase.ContainsKey(GlbCache.BaseOf(Api.Str(m, "name")))) canReuse = false;
            CheckBox cu = new CheckBox(); cu.SetBounds(16, y, 528, 36);
            Label lu = new Label(); lu.SetBounds(34, y + 36, 510, 32); lu.ForeColor = System.Drawing.Color.DimGray;
            if (prev == null)
            {
                cu.Text = "Solo exportar los modelos actualizados"; cu.Enabled = false;
                lu.Text = "Aún no hay ronda con modelos: esta vez se exportan los marcados.";
            }
            else if (!canReuse)
            {
                cu.Text = "Solo exportar los modelos actualizados (reutilizar los demás de R" + prevNum + ")"; cu.Enabled = false;
                lu.Text = "R" + prevNum + " tiene el modelo combinado en un solo GLB. Exporta esta vez «Por separado» y en las siguientes rondas solo se exportará lo que cambie.";
                mSep.Checked = true;
            }
            else
            {
                cu.Text = "Solo exportar los modelos marcados y reutilizar los demás de R" + prevNum + " (recomendado)"; cu.Checked = true;
                // se marcan solos los modelos cuyo archivo cambió después de R(n)
                int changed = 0;
                for (int i = 0; i < allRoots.Count; i++)
                {
                    string fp = GlbCache.FileOf(doc, allRoots[i]);
                    bool upd = fp == null || !File.Exists(fp) || File.GetLastWriteTimeUtc(fp) > prevAt;
                    cml.SetItemChecked(i, upd);
                    if (upd) changed++;
                }
                mSep.Checked = true;
                lu.Text = changed + " modelo(s) cambiaron después de R" + prevNum + " y quedaron marcados. Se exportan por separado; los demás no se vuelven a exportar.";
            }
            y += 72;
            Label lq = new Label(); lq.Text = "Calidad"; lq.SetBounds(16, y, 528, 18); y += 20;
            ComboBox cq = new ComboBox(); cq.DropDownStyle = ComboBoxStyle.DropDownList; cq.SetBounds(16, y, 528, 24); y += 40;
            cq.Items.AddRange(new object[] { "Exacta", "Media (1 cm, recomendada)", "Ligera (3 cm)", "Muy ligera (10 cm)" });
            cq.SelectedIndex = 1;
            Button ok = new Button(); ok.Text = "Exportar y publicar"; ok.SetBounds(16, y, 160, 34);
            Button none = new Button(); none.Text = "Publicar sin modelo"; none.SetBounds(186, y, 160, 34);
            Button cancel = new Button(); cancel.Text = "Cancelar"; cancel.SetBounds(444, y, 100, 34);
            bool res = false;
            ok.Click += delegate
            {
                List<ModelItem> chosen = ExportGlbPlugin.CheckedRoots(doc, cml);
                bool reuseRest = cu.Enabled && cu.Checked;
                if (reuseRest)
                {
                    // exportados por separado; de la ronda anterior se conservan los que no se re-exportan
                    HashSet<string> redo = new HashSet<string>();
                    foreach (ModelItem r in chosen) redo.Add(GlbCache.BaseOf(ExportGlbPlugin.ModelName(doc, r) + ".glb"));
                    o.ReuseRest = new List<Dictionary<string, object>>();
                    foreach (Dictionary<string, object> m in prev) if (!redo.Contains(GlbCache.BaseOf(Api.Str(m, "name")))) o.ReuseRest.Add(m);
                    if (chosen.Count == 0) { o.ReusePrev = true; o.Glb = false; res = true; f.Close(); return; }
                    o.Glb = true; o.ReusePrev = false; o.Separate = true; o.Roots = chosen;
                }
                else
                {
                    if (chosen.Count == 0) { MessageBox.Show("Marca al menos un modelo (o usa «Publicar sin modelo»).", f.Text); return; }
                    o.Glb = true; o.ReusePrev = false; o.ReuseRest = null;
                    o.Separate = chosen.Count >= 2 && mSep.Checked;
                    o.Roots = chosen.Count < nModels || o.Separate ? chosen : null;
                }
                double[] cells = { 0, 0.01, 0.03, 0.1 };
                o.Cell = cells[cq.SelectedIndex];
                res = true; f.Close();
            };
            none.Click += delegate { o.Glb = false; o.ReusePrev = false; res = true; f.Close(); };
            cancel.Click += delegate { res = false; f.Close(); };
            f.AcceptButton = ok; f.CancelButton = cancel;
            f.ClientSize = new System.Drawing.Size(560, y + 48);
            f.Controls.AddRange(new Control[] { l1, lm, cu, lu, lq, cq, ok, none, cancel });
            f.ShowDialog();
            return res;
        }

        private static Options Ask(Document doc, List<ClashTest> tests, List<Dictionary<string, object>> projects)
        {
            Form f = new Form();
            f.Text = T;
            f.FormBorderStyle = FormBorderStyle.FixedDialog;
            f.StartPosition = FormStartPosition.CenterScreen;
            f.MinimizeBox = false; f.MaximizeBox = false;
            f.ClientSize = new System.Drawing.Size(560, 560);
            f.Font = new System.Drawing.Font("Segoe UI", 9f);
            int y = 12;
            Label who = new Label(); who.ForeColor = System.Drawing.Color.DimGray;
            who.Text = "Sesión: " + Api.Email;

            // 1) proyecto
            Label lp = new Label(); lp.Text = "1 · Proyecto de la plataforma";
            ComboBox cp = new ComboBox(); cp.DropDownStyle = ComboBoxStyle.DropDownList;
            string linked = PlatformLink.LinkedProjectId();
            int sel = 0;
            for (int i = 0; i < projects.Count; i++)
            {
                Dictionary<string, object> p = projects[i];
                string code = Api.Str(p, "code");
                cp.Items.Add((string.IsNullOrEmpty(code) ? "" : code + " · ") + Api.Str(p, "name") + "   (última ronda: R" + Api.Str(p, "last_round") + ")");
                if (linked != null && string.Equals(Api.Str(p, "id"), linked, StringComparison.OrdinalIgnoreCase)) sel = i;
            }
            cp.SelectedIndex = sel;

            // 2) test de la plataforma al que se agrega (para el test marcado/seleccionado en la lista 5)
            Label la = new Label(); la.Text = "3 · Agregar a test de la plataforma (para el test seleccionado en la lista 2)";
            ComboBox ca = new ComboBox(); ca.DropDownStyle = ComboBoxStyle.DropDown;
            Label lainfo = new Label(); lainfo.ForeColor = System.Drawing.Color.DimGray;

            // 3) ronda: nueva (número consecutivo o el que elijas) o actualizar una existente
            Label ld = new Label(); ld.Text = "4 · Ronda";
            ComboBox cd = new ComboBox(); cd.DropDownStyle = ComboBoxStyle.DropDownList;
            Label lnum = new Label(); lnum.Text = "Ronda del test";
            NumericUpDown nu = new NumericUpDown(); nu.Minimum = 1; nu.Maximum = 9999;
            Label ln = new Label(); ln.Text = "Nombre de la ronda (consecutivo o personalizado)";
            TextBox tn = new TextBox();
            Label lninfo = new Label(); lninfo.ForeColor = System.Drawing.Color.DimGray;
            List<Dictionary<string, object>> rounds = new List<Dictionary<string, object>>();
            string autoName = null; // nombre propuesto (si el usuario no lo cambió, se actualiza solo)
            bool busyRound = false;
            int nextNum = 1;
            // cada test numera sus rondas: R1, R2, R3… (consecutivo del test al que va el primer test marcado)
            Dictionary<string, HashSet<int>> seqMap = new Dictionary<string, HashSet<int>>(StringComparer.OrdinalIgnoreCase);
            System.Func<string> primaryTarget = delegate { return null; };
            bool seqTouched = false;
            System.Func<string, int> nextSeqFor = delegate (string tg)
            {
                HashSet<int> h; int mx = 0;
                if (tg != null && seqMap.TryGetValue(tg.Trim(), out h)) foreach (int v in h) if (v > mx) mx = v;
                return mx + 1;
            };
            System.Func<string, int, bool> seqTaken = delegate (string tg, int n)
            {
                HashSet<int> h;
                return tg != null && seqMap.TryGetValue(tg.Trim(), out h) && h.Contains(n);
            };
            System.Action loadSeqs = delegate
            {
                seqMap = new Dictionary<string, HashSet<int>>(StringComparer.OrdinalIgnoreCase);
                try
                {
                    object[] arr = Api.Get("/rest/v1/clash_tests?select=name,round_seq&project_id=eq." + Uri.EscapeDataString(Api.Str(projects[cp.SelectedIndex], "id")) + "&limit=10000") as object[];
                    if (arr != null)
                        foreach (object it in arr)
                        {
                            Dictionary<string, object> d = it as Dictionary<string, object>;
                            string n = d != null ? (Api.Str(d, "name") ?? "").Trim() : "";
                            int sq = d != null ? (int)Api.Num(d, "round_seq", 0) : 0;
                            if (n.Length == 0 || n.StartsWith("~") || sq <= 0) continue;
                            HashSet<int> h;
                            if (!seqMap.TryGetValue(n, out h)) seqMap[n] = h = new HashSet<int>();
                            h.Add(sq);
                        }
                }
                catch { }
            };
            System.Func<int, Dictionary<string, object>> roundNo = delegate (int n)
            {
                foreach (Dictionary<string, object> r in rounds) if ((int)Api.Num(r, "number", 0) == n) return r;
                return null;
            };
            System.Action refreshRound = delegate
            {
                bool upd = cd.SelectedIndex > 0;
                string proposal;
                busyRound = true;
                if (upd)
                {
                    Dictionary<string, object> rr = rounds[cd.SelectedIndex - 1];
                    nu.Value = Math.Max(1, (int)Api.Num(rr, "number", 1));
                    proposal = Api.Str(rr, "name");
                    lninfo.Text = "Se actualiza esa ronda (no se crea otra). Si cambias el nombre, la ronda se renombra.";
                }
                else
                {
                    string tg = primaryTarget();
                    if (!seqTouched && tg != null) nu.Value = Math.Min(nu.Maximum, nextSeqFor(tg));
                    proposal = "Ronda " + (int)nu.Value + " · " + DateTime.Now.ToString("dd/MM/yyyy");
                    lninfo.Text = tg == null
                        ? "Marca un test en la lista 2: la ronda toma el siguiente número de ese test (R1, R2, R3…)."
                        : seqTaken(tg, (int)nu.Value)
                            ? "⚠ El test «" + tg + "» ya tiene la R" + (int)nu.Value + ". Elige otro número, o «Actualizar» esa ronda arriba, o bórrala en la plataforma."
                            : "Ronda nueva R" + (int)nu.Value + " del test «" + tg + "». Puedes cambiar el número (p. ej. para volver a publicar una ronda borrada).";
                }
                nu.Enabled = !upd;
                if (autoName == null || tn.Text == autoName) { autoName = proposal; tn.Text = proposal; }
                busyRound = false;
            };
            EventHandler loadRounds = delegate
            {
                int next = (int)Api.Num(projects[cp.SelectedIndex], "last_round", 0) + 1;
                rounds.Clear();
                cd.Items.Clear();
                cd.Items.Add("Ronda nueva");
                try
                {
                    object ro = Api.Get("/rest/v1/rounds?select=id,number,name,issued_at&project_id=eq." + Uri.EscapeDataString(Api.Str(projects[cp.SelectedIndex], "id")) + "&order=number.desc");
                    object[] arr = ro as object[];
                    if (arr != null)
                        foreach (object it in arr)
                        {
                            Dictionary<string, object> rr0 = it as Dictionary<string, object>;
                            if (rr0 == null) continue;
                            rounds.Add(rr0);
                            int n0 = (int)Api.Num(rr0, "number", 0);
                            if (n0 >= next) next = n0 + 1;
                            cd.Items.Add("Actualizar R" + Api.Str(rr0, "number") + " · " + Api.Str(rr0, "name") + "  (" + Api.Str(rr0, "issued_at") + ")");
                        }
                }
                catch { }
                loadSeqs();
                seqTouched = false;
                busyRound = true;
                nextNum = Math.Max(1, Math.Min(9999, next));
                nu.Value = nextNum;
                busyRound = false;
                autoName = null;
                cd.SelectedIndex = 0;
                refreshRound();
            };
            cd.SelectedIndexChanged += delegate
            {
                if (busyRound) return;
                if (cd.SelectedIndex == 0) { busyRound = true; nu.Value = nextNum; seqTouched = false; busyRound = false; }
                refreshRound();
            };
            nu.ValueChanged += delegate { if (!busyRound) { seqTouched = true; refreshRound(); } };
            cp.SelectedIndexChanged += loadRounds;
            loadRounds(null, null);

            // 4) notas
            Label lo = new Label(); lo.Text = "5 · Notas (opcional)";
            TextBox to = new TextBox();

            // 5) tests de Clash Detective (ninguno marcado por defecto)
            Label lt = new Label(); lt.Text = "2 · Tests de Clash Detective a publicar (marca los que quieras)";
            CheckedListBox cl = new CheckedListBox(); cl.CheckOnClick = true;
            foreach (ClashTest t in tests) cl.Items.Add(t.DisplayName + "  (" + NavClash.Results(t).Count + ")", false);

            string[] asMap = new string[tests.Count];
            Dictionary<string, int> known = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            const string NEW = "(test nuevo con el mismo nombre)";
            bool busyCombo = false;
            System.Action loadKnown = delegate
            {
                known = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
                try { known = Api.TestNames(Api.Str(projects[cp.SelectedIndex], "id")); } catch { }
                for (int i = 0; i < tests.Count; i++)
                {
                    string match = null;
                    foreach (string k in known.Keys) if (string.Equals(k, tests[i].DisplayName.Trim(), StringComparison.OrdinalIgnoreCase)) match = k;
                    asMap[i] = match;
                }
                busyCombo = true;
                ca.Items.Clear();
                ca.Items.Add(NEW);
                foreach (KeyValuePair<string, int> kv in known) ca.Items.Add(kv.Key);
                busyCombo = false;
            };
            System.Action showSel = delegate
            {
                int i = cl.SelectedIndex;
                ca.Enabled = i >= 0;
                busyCombo = true;
                if (i < 0) { ca.Text = ""; lainfo.Text = "Marca un test en la lista 2 para elegir a qué test de la plataforma se agrega esta ronda."; busyCombo = false; return; }
                ca.Text = asMap[i] ?? NEW;
                busyCombo = false;
                string target = asMap[i] ?? tests[i].DisplayName.Trim();
                int c; known.TryGetValue(target, out c);
                lainfo.Text = "«" + tests[i].DisplayName + "» → test «" + target + "»" + (c > 0 ? " · se agrega como una ronda más (ya tiene " + c + " ronda(s))." : " · test nuevo en la plataforma.");
            };
            ca.TextChanged += delegate
            {
                if (busyCombo || cl.SelectedIndex < 0) return;
                string v = ca.Text.Trim();
                asMap[cl.SelectedIndex] = v.Length == 0 || v == NEW ? null : v;
                showSel();
            };
            cl.SelectedIndexChanged += delegate { showSel(); };
            cp.SelectedIndexChanged += delegate { loadKnown(); showSel(); };
            loadKnown();
            showSel();
            primaryTarget = delegate
            {
                if (cl.CheckedIndices.Count == 0) return null;
                int i = cl.CheckedIndices[0];
                return asMap[i] ?? tests[i].DisplayName.Trim();
            };
            System.Action retarget = delegate { if (cd.SelectedIndex == 0 && !busyRound) refreshRound(); };
            cl.ItemCheck += delegate { if (f.IsHandleCreated) f.BeginInvoke((MethodInvoker)delegate { retarget(); }); };
            ca.TextChanged += delegate { retarget(); };
            cp.SelectedIndexChanged += delegate { retarget(); };

            // 6) capturas
            Label li = new Label(); li.Text = "6 · Capturas de cada interferencia";
            ComboBox ci = new ComboBox(); ci.DropDownStyle = ComboBoxStyle.DropDownList;
            ci.Items.AddRange(new object[] { "Todas (más lento)", "Solo las New / Active (recomendado)", "Ninguna" });
            ci.SelectedIndex = 1;

            Label hint = new Label(); hint.ForeColor = System.Drawing.Color.DimGray;
            hint.Text = "Se publican las interferencias con sus capturas, sin modelo GLB (si actualizas una ronda, conserva sus modelos). Los modelos se suben aparte en la plataforma (Rondas › Modelos).";

            // acomodo en el orden pedido
            who.SetBounds(16, y, 528, 18); y += 24;
            lp.SetBounds(16, y, 528, 18); y += 20; cp.SetBounds(16, y, 528, 24); y += 34;
            lt.SetBounds(16, y, 528, 18); y += 20; cl.SetBounds(16, y, 528, 120); y += 128;
            la.SetBounds(16, y, 528, 18); y += 20; ca.SetBounds(16, y, 528, 24); y += 28; lainfo.SetBounds(16, y, 528, 32); y += 38;
            ld.SetBounds(16, y, 528, 18); y += 20; cd.SetBounds(16, y, 528, 24); y += 30;
            lnum.SetBounds(16, y, 70, 18); ln.SetBounds(96, y, 448, 18); y += 20;
            nu.SetBounds(16, y, 70, 24); tn.SetBounds(96, y, 448, 24); y += 28; lninfo.SetBounds(16, y, 528, 32); y += 38;
            lo.SetBounds(16, y, 528, 18); y += 20; to.SetBounds(16, y, 528, 24); y += 34;
            li.SetBounds(16, y, 528, 18); y += 20; ci.SetBounds(16, y, 528, 24); y += 32;
            hint.SetBounds(16, y, 528, 34); y += 40;

            Button ok = new Button(); ok.Text = "Publicar"; ok.SetBounds(16, y, 150, 34);
            Button cancel = new Button(); cancel.Text = "Cancelar"; cancel.SetBounds(444, y, 100, 34);
            Options res = null;
            ok.Click += delegate
            {
                if (cl.CheckedIndices.Count == 0) { MessageBox.Show("Marca al menos un test en la lista 2.", T); return; }
                if (tn.Text.Trim().Length == 0) { MessageBox.Show("Escribe el nombre de la ronda.", T); return; }
                Options o = new Options();
                Dictionary<string, object> p = projects[cp.SelectedIndex];
                o.ProjectId = Api.Str(p, "id");
                o.ProjectName = Api.Str(p, "name");
                o.Name = tn.Text.Trim();
                if (cd.SelectedIndex > 0)
                {
                    Dictionary<string, object> rr = rounds[cd.SelectedIndex - 1];
                    o.IntoRoundId = Api.Str(rr, "id");
                    o.IntoRoundLabel = "R" + Api.Str(rr, "number") + " · " + Api.Str(rr, "name");
                    if (MessageBox.Show("Se actualizará la ronda " + o.IntoRoundLabel + ":\n\nLos tests marcados sustituyen a los del mismo nombre en esa ronda (sus interferencias anteriores se reemplazan). Los demás tests de la ronda no cambian y NO se crea una ronda nueva.\n\nEl seguimiento, responsables y comentarios se conservan (van con cada interferencia).\n\n¿Continuar?", T, MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
                }
                else
                {
                    string tg = primaryTarget();
                    if (tg != null && seqTaken(tg, (int)nu.Value)) { MessageBox.Show("El test «" + tg + "» ya tiene la ronda R" + (int)nu.Value + ".\n\nElige otro número, o en «4 · Ronda» elige «Actualizar» esa ronda, o bórrala en la plataforma y vuelve a publicar.", T); return; }
                    o.Number = (int)nu.Value;
                    if (cl.CheckedIndices.Count > 0) o.SeqTest = tests[cl.CheckedIndices[0]];
                }
                o.Notes = to.Text.Trim();
                HashSet<string> used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (int i in cl.CheckedIndices)
                {
                    string target = asMap[i] ?? tests[i].DisplayName;
                    if (!used.Add(target.Trim())) { MessageBox.Show("Dos tests marcados van al mismo test de la plataforma («" + target + "»). Cada test solo puede recibir uno por ronda.", T); return; }
                    o.Tests.Add(tests[i]);
                    if (asMap[i] != null) o.As[tests[i]] = asMap[i];
                }
                o.Images = ci.SelectedIndex;
                res = o;
                f.Close();
            };
            cancel.Click += delegate { f.Close(); };
            f.AcceptButton = ok; f.CancelButton = cancel;
            f.ClientSize = new System.Drawing.Size(560, y + 48);
            f.Controls.AddRange(new Control[] { who, lp, cp, lt, cl, la, ca, lainfo, ld, cd, lnum, nu, ln, tn, lninfo, lo, to, li, ci, hint, ok, cancel });
            f.ShowDialog();
            return res;
        }
    }

    // ====================================================================== caché de GLB publicados
    /// <summary>Recuerda qué GLB se subieron para cada modelo (archivo + fecha + tamaño + calidad): si el modelo
    /// no cambió, la siguiente publicación los reutiliza en lugar de exportar y subir de nuevo.</summary>
    internal static class GlbCache
    {
        private static string FileP { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "BIMLoading", "glb_publicados.txt"); } }

        /// <summary>Nombre base de un GLB («modelo.glb», «modelo_parte2.glb» → «modelo»), para emparejar con los modelos de Navisworks.</summary>
        internal static string BaseOf(string glbName)
        {
            string n = Path.GetFileNameWithoutExtension(glbName ?? "").ToLowerInvariant();
            int i = n.LastIndexOf("_parte", StringComparison.Ordinal);
            if (i > 0) { int k; if (int.TryParse(n.Substring(i + 6), out k)) n = n.Substring(0, i); }
            StringBuilder b = new StringBuilder();
            foreach (char c in n) b.Append(char.IsLetterOrDigit(c) && c < 128 || c == '.' || c == '-' ? c : '_');
            return b.ToString();
        }

        /// <summary>Archivo NWC/NWD/RVT de cada modelo cargado.</summary>
        internal static string FileOf(Document doc, ModelItem root)
        {
            try { foreach (Model m in doc.Models) if (m.RootItem != null && m.RootItem.Equals(root)) return m.FileName; } catch { }
            return null;
        }

        internal static string Key(Document doc, string projectId, double cell, List<ModelItem> roots)
        {
            try
            {
                StringBuilder k = new StringBuilder(projectId + "|" + cell.ToString(CultureInfo.InvariantCulture));
                foreach (ModelItem r in roots)
                {
                    string file = null;
                    foreach (Model m in doc.Models) if (m.RootItem != null && m.RootItem.Equals(r)) { file = m.FileName; break; }
                    if (string.IsNullOrEmpty(file) || !File.Exists(file)) return null; // sin archivo: no se puede saber si cambió
                    FileInfo fi = new FileInfo(file);
                    k.Append("|").Append(fi.FullName.ToLowerInvariant()).Append("*").Append(fi.LastWriteTimeUtc.Ticks).Append("*").Append(fi.Length);
                }
                return k.ToString();
            }
            catch { return null; }
        }

        private static Dictionary<string, string> Load()
        {
            Dictionary<string, string> d = new Dictionary<string, string>();
            try
            {
                if (File.Exists(FileP))
                    foreach (string line in File.ReadAllLines(FileP, Encoding.UTF8))
                    {
                        int i = line.IndexOf('\t');
                        if (i > 0) d[line.Substring(0, i)] = line.Substring(i + 1);
                    }
            }
            catch { }
            return d;
        }

        internal static List<Dictionary<string, object>> Get(string key)
        {
            string json;
            if (!Load().TryGetValue(key, out json)) return null;
            try
            {
                List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
                foreach (object o in (object[])Api.Json().DeserializeObject(json))
                {
                    Dictionary<string, object> m = (Dictionary<string, object>)o;
                    string sp = Api.Str(m, "storage_path");
                    if (sp != null && !Api.Exists("models", sp)) return null; // se borró de la plataforma
                    list.Add(m);
                }
                return list.Count > 0 ? list : null;
            }
            catch { return null; }
        }

        internal static void Put(string key, List<Dictionary<string, object>> models)
        {
            try
            {
                Dictionary<string, string> d = Load();
                d[key] = Api.Json().Serialize(models);
                Directory.CreateDirectory(Path.GetDirectoryName(FileP));
                List<string> lines = new List<string>();
                foreach (KeyValuePair<string, string> kv in d) lines.Add(kv.Key + "\t" + kv.Value);
                File.WriteAllLines(FileP, lines.ToArray(), Encoding.UTF8);
            }
            catch { }
        }

        /// <summary>Modelos de la última ronda del proyecto que tenga modelos.</summary>
        internal static List<Dictionary<string, object>> PreviousModels(string projectId, out int number)
        {
            DateTime c;
            return PreviousModels(projectId, out number, out c);
        }

        internal static List<Dictionary<string, object>> PreviousModels(string projectId, out int number, out DateTime created)
        {
            number = 0; created = DateTime.MinValue;
            object o = Api.Get("/rest/v1/rounds?select=number,models,created_at&project_id=eq." + Uri.EscapeDataString(projectId) + "&order=number.desc&limit=20");
            object[] arr = o as object[];
            if (arr != null)
                foreach (object it in arr)
                {
                    Dictionary<string, object> r = it as Dictionary<string, object>;
                    List<Dictionary<string, object>> ms = r != null ? Api.List(r, "models") : null;
                    if (ms != null && ms.Count > 0)
                    {
                        number = (int)Api.Num(r, "number", 0);
                        DateTime.TryParse(Api.Str(r, "created_at") ?? "", CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out created);
                        return ms;
                    }
                }
            return null;
        }
    }

    // ====================================================================== Traer seguimiento / Subir estatus
    internal static class SyncTracking
    {
        private const string T = "BIM Loading · Seguimiento";

        internal static string ProjectOrAsk()
        {
            string pid = PlatformLink.LinkedProjectId();
            if (pid != null) return pid;
            MessageBox.Show("Este modelo aún no está vinculado a un proyecto de la plataforma.\nUsa «Vincular proyecto» o publica una ronda primero.", T, MessageBoxButtons.OK, MessageBoxIcon.Information);
            return null;
        }

        /// <summary>Plataforma → Clash Detective: estatus, asignado, aprobado por / fecha y comentarios nuevos.</summary>
        internal static int Pull()
        {
            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
            if (doc == null || doc.IsClear) { MessageBox.Show("Abre primero un modelo en Navisworks.", T); return 0; }
            string pid = ProjectOrAsk();
            if (pid == null) return 0;
            // 1) elegir test  2) elegir ronda
            string testName, roundId;
            try { if (!PickTestRound(doc, pid, out testName, out roundId)) return 0; }
            catch (OperationCanceledException) { return 0; }
            catch (Exception ex) { MessageBox.Show("No se pudo leer la plataforma:\n" + ex.Message, T, MessageBoxButtons.OK, MessageBoxIcon.Error); return 0; }
            Dictionary<string, object> res;
            try
            {
                Dictionary<string, object> body = new Dictionary<string, object>();
                body["project_id"] = pid;
                body["round_id"] = roundId;
                res = Api.Call("pull", body);
            }
            catch (OperationCanceledException) { return 0; }
            catch (Exception ex) { MessageBox.Show("No se pudo leer la plataforma:\n" + ex.Message, T, MessageBoxButtons.OK, MessageBoxIcon.Error); return 0; }
            Dictionary<string, object> round = Api.Obj(res, "round");
            if (round == null) { MessageBox.Show("La ronda ya no existe en la plataforma.", T); return 0; }
            List<Dictionary<string, object>> rows = new List<Dictionary<string, object>>();
            foreach (Dictionary<string, object> c in Api.List(res, "clashes"))
                if (string.Equals((Api.Str(c, "test_name") ?? "").Trim(), testName, StringComparison.OrdinalIgnoreCase)) rows.Add(c);
            if (rows.Count == 0) { MessageBox.Show("El test «" + testName + "» no tiene interferencias en la ronda R" + Api.Str(round, "number") + ".", T); return 0; }
            if (MessageBox.Show("Se aplicará al Clash Detective lo que el equipo registró en la plataforma para el test «" + testName + "», ronda R" + Api.Str(round, "number") + " «" + Api.Str(round, "name") + "» (" + rows.Count + " interferencias):\n\n· Estatus, Asignado a, Aprobado por y fecha\n· Comentarios nuevos (no se borra nada)\n\nSe recomienda guardar una copia del NWF/NWD antes. ¿Continuar?", T, MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return 0;
            int found, missing, changed, comments;
            ApplyRows(doc, rows, out found, out missing, out changed, out comments);
            MessageBox.Show("Ronda R" + Api.Str(round, "number") + ": " + found + " interferencias encontradas en este modelo.\n\n· Con cambios aplicados: " + changed + "\n· Comentarios agregados: " + comments + (missing > 0 ? "\n\nNo están en este modelo: " + missing + " (de otros tests o ya no existen)." : "") + "\n\nGuarda el NWF/NWD para conservar los cambios.", T, MessageBoxButtons.OK, MessageBoxIcon.Information);
            return 0;
        }

        /// <summary>Ventana: 1) test de la plataforma, 2) ronda de ese test (la más reciente por defecto).</summary>
        private static bool PickTestRound(Document doc, string pid, out string testName, out string roundId)
        {
            testName = null; roundId = null;
            string q = Uri.EscapeDataString(pid);
            Dictionary<string, Dictionary<string, object>> roundById = new Dictionary<string, Dictionary<string, object>>();
            object[] ra = Api.Get("/rest/v1/rounds?select=id,number,name,issued_at&project_id=eq." + q + "&order=number.desc") as object[];
            if (ra != null) foreach (object it in ra) { Dictionary<string, object> r = it as Dictionary<string, object>; if (r != null) roundById[Api.Str(r, "id")] = r; }
            if (roundById.Count == 0) { MessageBox.Show("El proyecto aún no tiene rondas en la plataforma.", T); return false; }
            // test → rondas donde aparece (con su número de interferencias)
            SortedDictionary<string, List<KeyValuePair<Dictionary<string, object>, int>>> byTest =
                new SortedDictionary<string, List<KeyValuePair<Dictionary<string, object>, int>>>(StringComparer.OrdinalIgnoreCase);
            object[] ta = Api.Get("/rest/v1/clash_tests?select=name,round_id,summary&project_id=eq." + q) as object[];
            if (ta != null)
                foreach (object it in ta)
                {
                    Dictionary<string, object> t = it as Dictionary<string, object>;
                    if (t == null) continue;
                    string n = (Api.Str(t, "name") ?? "").Trim();
                    Dictionary<string, object> r;
                    if (n.Length == 0 || n.StartsWith("~") || !roundById.TryGetValue(Api.Str(t, "round_id") ?? "", out r)) continue;
                    Dictionary<string, object> sm = Api.Obj(t, "summary");
                    int total = sm != null ? (int)Api.Num(sm, "total", 0) : 0;
                    List<KeyValuePair<Dictionary<string, object>, int>> l;
                    if (!byTest.TryGetValue(n, out l)) byTest[n] = l = new List<KeyValuePair<Dictionary<string, object>, int>>();
                    l.Add(new KeyValuePair<Dictionary<string, object>, int>(r, total));
                }
            if (byTest.Count == 0) { MessageBox.Show("El proyecto aún no tiene tests publicados en la plataforma.", T); return false; }
            foreach (List<KeyValuePair<Dictionary<string, object>, int>> l in byTest.Values)
                l.Sort(delegate (KeyValuePair<Dictionary<string, object>, int> a, KeyValuePair<Dictionary<string, object>, int> b)
                { return Api.Num(b.Key, "number", 0).CompareTo(Api.Num(a.Key, "number", 0)); });

            Form f = new Form();
            f.Text = T; f.FormBorderStyle = FormBorderStyle.FixedDialog; f.StartPosition = FormStartPosition.CenterScreen;
            f.MinimizeBox = false; f.MaximizeBox = false; f.Font = new System.Drawing.Font("Segoe UI", 9f);
            int y = 12;
            Label l1 = new Label(); l1.Text = "1 · Test de la plataforma"; l1.SetBounds(16, y, 488, 18); y += 20;
            ComboBox ct = new ComboBox(); ct.DropDownStyle = ComboBoxStyle.DropDownList; ct.SetBounds(16, y, 488, 24); y += 34;
            Label l2 = new Label(); l2.Text = "2 · Ronda"; l2.SetBounds(16, y, 488, 18); y += 20;
            ComboBox cr = new ComboBox(); cr.DropDownStyle = ComboBoxStyle.DropDownList; cr.SetBounds(16, y, 488, 24); y += 34;
            Label info = new Label(); info.ForeColor = System.Drawing.Color.DimGray; info.SetBounds(16, y, 488, 34); y += 40;
            info.Text = "Se aplican a Clash Detective el estatus, asignado, aprobado y los comentarios nuevos de ese test en esa ronda.";
            Button ok = new Button(); ok.Text = "Traer seguimiento"; ok.SetBounds(16, y, 150, 32);
            Button cancel = new Button(); cancel.Text = "Cancelar"; cancel.SetBounds(404, y, 100, 32);
            f.ClientSize = new System.Drawing.Size(520, y + 46);

            List<string> names = new List<string>(byTest.Keys);
            HashSet<string> inDoc = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            try { foreach (ClashTest t in NavClash.Tests(doc)) inDoc.Add((t.DisplayName ?? "").Trim()); } catch { }
            int selT = 0;
            for (int i = 0; i < names.Count; i++)
            {
                ct.Items.Add(names[i] + (inDoc.Contains(names[i]) ? "" : "   (no está en este modelo)"));
                if (selT == 0 && inDoc.Contains(names[i])) selT = i;
            }
            ct.SelectedIndexChanged += delegate
            {
                cr.Items.Clear();
                foreach (KeyValuePair<Dictionary<string, object>, int> kv in byTest[names[ct.SelectedIndex]])
                    cr.Items.Add("R" + Api.Str(kv.Key, "number") + " · " + Api.Str(kv.Key, "name") + "  (" + Api.Str(kv.Key, "issued_at") + ") · " + kv.Value + " interferencias");
                if (cr.Items.Count > 0) cr.SelectedIndex = 0;
            };
            ct.SelectedIndex = selT;
            bool accepted = false;
            ok.Click += delegate { if (cr.SelectedIndex < 0) return; accepted = true; f.Close(); };
            cancel.Click += delegate { f.Close(); };
            f.AcceptButton = ok; f.CancelButton = cancel;
            f.Controls.AddRange(new Control[] { l1, ct, l2, cr, info, ok, cancel });
            f.ShowDialog();
            if (!accepted) return false;
            testName = names[ct.SelectedIndex];
            roundId = Api.Str(byTest[testName][cr.SelectedIndex].Key, "id");
            return true;
        }

        internal static void ApplyRows(Document doc, List<Dictionary<string, object>> rows, out int found, out int missing, out int changed, out int comments)
        {
            found = 0; missing = 0; changed = 0; comments = 0;
            Dictionary<string, NavClash.Row> byKey = new Dictionary<string, NavClash.Row>();
            Dictionary<string, NavClash.Row> byName = new Dictionary<string, NavClash.Row>();
            NavClash.Index(doc, byKey, byName);
            DocumentClashTests data = doc.GetClash().TestsData;
            string me = Environment.UserName;
            using (Transaction tx = doc.BeginTransaction("BIM Loading · Traer seguimiento"))
            {
                foreach (Dictionary<string, object> c in rows)
                {
                    NavClash.Row row;
                    string key = Api.Str(c, "clash_key") ?? "";
                    if (!byKey.TryGetValue(key, out row))
                        byName.TryGetValue(((Api.Str(c, "test_name") ?? "") + "|" + (Api.Str(c, "name") ?? "")).ToLowerInvariant(), out row);
                    if (row == null) { missing++; continue; }
                    found++;
                    bool any = false;
                    ClashResult r = row.Result;
                    string approvedBy = Api.Str(c, "approvedBy");
                    string resolvedBy = Api.Str(c, "resolvedBy");
                    ClashResultStatus st;
                    bool hasSt = NavClash.ParseStatus(Api.Str(c, "status"), out st);
                    string by = hasSt && st == ClashResultStatus.Resolved ? resolvedBy : approvedBy;
                    Assignee who = !string.IsNullOrEmpty(by) ? new Assignee(by) : new Assignee(me);
                    if (hasSt && r.Status != st) { data.TestsEditResultStatus(r, st, who); any = true; }
                    else if (hasSt && st == ClashResultStatus.Resolved && !string.IsNullOrEmpty(resolvedBy) && resolvedBy != NavClash.ResolvedBy(r))
                    { data.TestsEditResultStatus(r, st, new Assignee(resolvedBy)); any = true; } // «Resuelto por»
                    string desc = Api.Str(c, "description");
                    if (desc != null && desc != (r.Description ?? "")) { data.TestsEditResultDescription(r, desc); any = true; }
                    int prio;
                    string ps = Api.Str(c, "priority");
                    if (!string.IsNullOrEmpty(ps) && int.TryParse(ps, NumberStyles.Integer, CultureInfo.InvariantCulture, out prio))
                    {
                        int? cur = NavClash.Priority(r);
                        if (cur.HasValue && cur.Value != prio && NavClash.SetPriority(data, r, prio)) any = true;
                    }
                    string assigned = Api.Str(c, "assignedTo") ?? "";
                    if (assigned != NavClash.Who(r.AssignedTo)) { data.TestsEditResultAssignedTo(r, assigned.Length > 0 ? new Assignee(assigned) : new Assignee()); any = true; }
                    if (!string.IsNullOrEmpty(approvedBy) && approvedBy != NavClash.Who(r.ApprovedBy)) { data.TestsEditResultApprovedBy(r, new Assignee(approvedBy)); any = true; }
                    DateTime ad;
                    string ads = Api.Str(c, "approvedDate");
                    if (!string.IsNullOrEmpty(ads) && DateTime.TryParse(ads, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out ad))
                    {
                        ad = ad.ToLocalTime();
                        if (!r.ApprovedTime.HasValue || r.ApprovedTime.Value.Date != ad.Date) { data.TestsEditResultApprovedTime(r, ad); any = true; }
                    }
                    int added = AddComments(data, r, Api.List(c, "comments"), me);
                    comments += added;
                    if (any || added > 0) changed++;
                }
                tx.Commit();
            }
        }

        internal static int AddComments(DocumentClashTests data, ClashResult r, List<Dictionary<string, object>> list, string me)
        {
            if (list.Count == 0) return 0;
            HashSet<string> have = new HashSet<string>();
            foreach (Comment c in r.Comments) { have.Add((c.Body ?? "").Trim()); have.Add(NavClash.Plain(c.Body)); }
            CommentCollection cc = new CommentCollection(r.Comments);
            int added = 0;
            foreach (Dictionary<string, object> m in list)
            {
                string body = (Api.Str(m, "body") ?? "").Trim();
                if (body.Length == 0 || have.Contains(body) || have.Contains(NavClash.Plain(body))) continue;
                string user = Api.Str(m, "author");
                Comment c = new Comment(body, CommentStatus.New, new Assignee(string.IsNullOrEmpty(user) ? me : user));
                DateTime cd;
                if (DateTime.TryParse(Api.Str(m, "date") ?? "", CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out cd)) c.CreationDate = cd.ToLocalTime();
                cc.Add(c);
                have.Add(body);
                added++;
            }
            if (added > 0) data.TestsEditResultComments(r, cc);
            return added;
        }

        /// <summary>Los campos que se sincronizan de Navisworks a la plataforma (una fila por interferencia).</summary>
        internal static List<Dictionary<string, object>> SyncItems(Document doc, bool withComments)
        {
            List<Dictionary<string, object>> items = new List<Dictionary<string, object>>();
            foreach (ClashTest t in NavClash.Tests(doc))
                foreach (NavClash.Row row in NavClash.Results(t))
                {
                    ClashResult r = row.Result;
                    Dictionary<string, object> d = new Dictionary<string, object>();
                    d["clash_key"] = NavClash.Key(r);
                    d["status"] = NavClash.Status(r.Status);
                    d["assignedTo"] = NavClash.Who(r.AssignedTo);
                    d["approvedBy"] = NavClash.Who(r.ApprovedBy);
                    d["approvedDate"] = r.ApprovedTime.HasValue ? NavClash.Iso(r.ApprovedTime.Value) : "";
                    if (!withComments) { items.Add(d); continue; }
                    d["resolvedBy"] = NavClash.ResolvedBy(r);
                    d["resolvedDate"] = NavClash.ResolvedDate(r) ?? "";
                    d["description"] = r.Description ?? "";
                    int? pr = NavClash.Priority(r);
                    if (pr.HasValue) d["priority"] = pr.Value;
                    List<Dictionary<string, object>> cs = new List<Dictionary<string, object>>();
                    if (r.Comments != null)
                        foreach (Comment cm in r.Comments)
                        {
                            string body = NavClash.Plain(cm.Body);
                            if (body.Length == 0) continue;
                            Dictionary<string, object> x = new Dictionary<string, object>();
                            x["body"] = body;
                            x["author"] = NavClash.Who(NavClash.Get(cm, "Author"));
                            cs.Add(x);
                        }
                    if (cs.Count > 0) d["comments"] = cs;
                    items.Add(d);
                }
            return items;
        }

        /// <summary>Sincronizaciones pedidas desde la plataforma que Navisworks aún no aplica.</summary>
        internal static List<Dictionary<string, object>> Pending(string pid)
        {
            Dictionary<string, object> b = new Dictionary<string, object>();
            b["project_id"] = pid;
            b["since"] = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture);
            return Api.List(Api.Call("changes", b), "sync_requests");
        }

        /// <summary>Aplica en Clash Detective una sincronización pedida desde la plataforma y la marca como aplicada.</summary>
        internal static string ApplyRequest(Document doc, string pid, Dictionary<string, object> req)
        {
            Dictionary<string, object> body = new Dictionary<string, object>();
            body["project_id"] = pid;
            body["round_id"] = Api.Str(req, "round_id");
            string test = Api.Str(req, "test_name");
            if (!string.IsNullOrEmpty(test)) body["test_name"] = test;
            Dictionary<string, object> res = Api.Call("pull", body);
            Dictionary<string, object> round = Api.Obj(res, "round");
            List<Dictionary<string, object>> rows = Api.List(res, "clashes");
            int found, missing, changed, comments;
            ApplyRows(doc, rows, out found, out missing, out changed, out comments);
            Dictionary<string, object> done = new Dictionary<string, object>();
            done["project_id"] = pid;
            done["id"] = Api.Str(req, "id");
            Dictionary<string, object> result = new Dictionary<string, object>();
            result["found"] = found; result["changed"] = changed; result["comments"] = comments; result["missing"] = missing;
            done["result"] = result;
            try { Api.Call("sync_done", done); } catch { }
            return "Ronda R" + Api.Str(round, "number") + (string.IsNullOrEmpty(test) ? "" : " · " + test) + ": " + found + " interferencias encontradas, " + changed + " con cambios, " + comments + " comentario(s) nuevo(s)"
                + (missing > 0 ? " (" + missing + " no están en este modelo)" : "") + ".";
        }

        /// <summary>Botón «Sincronizar» en Navisworks: lo de Clash Detective se comparte en la plataforma.</summary>
        internal static int Sync()
        {
            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
            if (doc == null || doc.IsClear) { MessageBox.Show("Abre primero un modelo en Navisworks.", T); return 0; }
            string pid = ProjectOrAsk();
            if (pid == null) return 0;
            string testName, roundId;
            try
            {
                // si alguien pidió sincronizar desde la plataforma, se ofrece aplicarlo antes de mandar lo de Navisworks
                List<Dictionary<string, object>> pend = Pending(pid);
                if (pend.Count > 0)
                {
                    StringBuilder sb = new StringBuilder();
                    foreach (Dictionary<string, object> q in pend)
                        sb.AppendLine("· " + (Api.Str(q, "requested_name") ?? "Plataforma") + " · " + (Api.Str(q, "test_name") ?? "todos los tests") + " · " + (Api.Str(q, "created_at") ?? "").Replace("T", " ").Substring(0, Math.Min(16, (Api.Str(q, "created_at") ?? "").Length)));
                    if (MessageBox.Show("La plataforma pidió sincronizar hacia Navisworks:\n\n" + sb + "\n¿Aplicarlo primero en Clash Detective? (recomendado, para no sobrescribir los cambios del equipo)", T, MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes)
                        foreach (Dictionary<string, object> q in pend) ApplyRequest(doc, pid, q);
                }
                if (!PickTestRound(doc, pid, out testName, out roundId)) return 0;
            }
            catch (OperationCanceledException) { return 0; }
            catch (Exception ex) { MessageBox.Show("No se pudo leer la plataforma:\n" + ex.Message, T, MessageBoxButtons.OK, MessageBoxIcon.Error); return 0; }
            if (MessageBox.Show("Se compartirá en la plataforma lo que tiene Clash Detective para el test «" + testName + "» (Navisworks manda):\n\n· Status, Assigned To, Priority, Description\n· Approved By / Date Approved, Resolved By / Date Resolved\n· Comentarios nuevos (no se borra nada)\n\n¿Continuar?", T, MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return 0;
            try
            {
                Dictionary<string, object> body = new Dictionary<string, object>();
                body["project_id"] = pid;
                body["round_id"] = roundId;
                body["test_name"] = testName;
                body["items"] = SyncItems(doc, true);
                Dictionary<string, object> res = Api.Call("push_status", body);
                Dictionary<string, object> round = Api.Obj(res, "round");
                MessageBox.Show("Sincronizado con la plataforma · R" + Api.Str(round, "number") + " · " + testName + "\n\n· Interferencias encontradas: " + Api.Str(res, "matched") + "\n· Con cambios: " + Api.Str(res, "changed") + "\n· Comentarios nuevos: " + Api.Str(res, "comments_added"), T, MessageBoxButtons.OK, MessageBoxIcon.Information);
                CoordPane.RefreshIfOpen();
            }
            catch (OperationCanceledException) { }
            catch (Exception ex) { MessageBox.Show("No se pudo sincronizar:\n" + ex.Message, T, MessageBoxButtons.OK, MessageBoxIcon.Error); }
            return 0;
        }

        /// <summary>Clash Detective → plataforma: estatus, asignado y aprobado de la última ronda.</summary>
        internal static int Push()
        {
            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
            if (doc == null || doc.IsClear) { MessageBox.Show("Abre primero un modelo en Navisworks.", T); return 0; }
            string pid = ProjectOrAsk();
            if (pid == null) return 0;
            if (MessageBox.Show("Se subirán a la última ronda de la plataforma los Estatus, «Asignado a» y «Aprobado por» que tienen las interferencias en este Clash Detective (Navisworks manda).\n\nLas interferencias que no estén en la ronda se ignoran. ¿Continuar?", T, MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return 0;
            List<Dictionary<string, object>> items = new List<Dictionary<string, object>>();
            foreach (ClashTest t in NavClash.Tests(doc))
                foreach (NavClash.Row row in NavClash.Results(t))
                {
                    ClashResult r = row.Result;
                    Dictionary<string, object> d = new Dictionary<string, object>();
                    d["clash_key"] = NavClash.Key(r);
                    d["status"] = NavClash.Status(r.Status);
                    d["assignedTo"] = NavClash.Who(r.AssignedTo);
                    d["approvedBy"] = NavClash.Who(r.ApprovedBy);
                    d["approvedDate"] = r.ApprovedTime.HasValue ? NavClash.Iso(r.ApprovedTime.Value) : "";
                    items.Add(d);
                }
            try
            {
                Dictionary<string, object> body = new Dictionary<string, object>();
                body["project_id"] = pid;
                body["items"] = items;
                Dictionary<string, object> res = Api.Call("push_status", body);
                Dictionary<string, object> round = Api.Obj(res, "round");
                MessageBox.Show("Ronda R" + Api.Str(round, "number") + ": " + Api.Str(res, "changed") + " interferencias actualizadas en la plataforma.\nEl seguimiento (Asignaciones) se sincroniza solo.", T, MessageBoxButtons.OK, MessageBoxIcon.Information);
                CoordPane.RefreshIfOpen();
            }
            catch (OperationCanceledException) { }
            catch (Exception ex) { MessageBox.Show("No se pudo subir:\n" + ex.Message, T, MessageBoxButtons.OK, MessageBoxIcon.Error); }
            return 0;
        }
    }
}
#endif
