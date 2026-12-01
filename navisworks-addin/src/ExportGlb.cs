// BIM Loading · Exportar GLB — exporta el modelo abierto en Navisworks a un GLB ligero para la plataforma
// de coordinación. La geometría sale en las MISMAS coordenadas que el Clash Detective (sin desfase):
//   · un nodo por elemento, con su Element ID / GUID / categoría / nivel en «extras» (para enlazar clashes)
//   · vértices relativos a un origen (precisión float32) y el origen en el nodo raíz (doble precisión)
//   · vértices compartidos, materiales por color y sin texturas (archivo pequeño)
// Conversión de ejes: Navisworks (Z arriba) → glTF (Y arriba): (x, y, z) → (x, z, −y), en metros.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Windows.Forms;
using Autodesk.Navisworks.Api;
using Autodesk.Navisworks.Api.Plugins;
using ComApi = Autodesk.Navisworks.Api.Interop.ComApi;
using ComBridge = Autodesk.Navisworks.Api.ComApi.ComApiBridge;

namespace BIMLoading.WebToXml
{
    [Plugin("ExportGlb", "BIMLoading", DisplayName = "Exportar GLB", ToolTip = "Exporta el modelo a GLB ligero para la plataforma de coordinación BIM Loading")]
    [AddInPlugin(AddInLocation.AddIn)]
    public class ExportGlbPlugin : AddInPlugin
    {
        // ------------------------------------------------------------------ datos
        private class Prim
        {
            public int Material;
            public List<float> Pos = new List<float>();
            public List<float> Nrm = new List<float>();
            public List<int> Idx = new List<int>();
            public Dictionary<VKey, int> Map = new Dictionary<VKey, int>();
        }

        private class Elem
        {
            public string Name, ElementId, Guid, Category, Level, Source;
            public Dictionary<int, Prim> Prims = new Dictionary<int, Prim>();
        }

        private struct VKey : IEquatable<VKey>
        {
            public int X, Y, Z, NX, NY, NZ;
            public bool Equals(VKey o) { return X == o.X && Y == o.Y && Z == o.Z && NX == o.NX && NY == o.NY && NZ == o.NZ; }
            public override bool Equals(object o) { return o is VKey && Equals((VKey)o); }
            public override int GetHashCode()
            {
                unchecked { int h = X; h = h * 397 ^ Y; h = h * 397 ^ Z; h = h * 31 ^ NX; h = h * 31 ^ NY; h = h * 31 ^ NZ; return h; }
            }
        }

        private class Mat { public float R, G, B, A; }

        // ------------------------------------------------------------------ recolector de triángulos (COM)
        private class Collector : ComApi.InwSimplePrimitivesCB
        {
            public double[] M = new double[16];
            public double Scale = 1, Ox, Oy, Oz;
            public Prim Target;
            public long Triangles;

            private static double At(Array a, int i) { return Convert.ToDouble(a.GetValue(a.GetLowerBound(0) + i)); }

            private void World(ComApi.InwSimpleVertex v, out double x, out double y, out double z)
            {
                Array c = (Array)(object)v.coord;
                double lx = At(c, 0), ly = At(c, 1), lz = At(c, 2);
                x = (M[0] * lx + M[4] * ly + M[8] * lz + M[12]) * Scale - Ox;
                y = (M[1] * lx + M[5] * ly + M[9] * lz + M[13]) * Scale - Oy;
                z = (M[2] * lx + M[6] * ly + M[10] * lz + M[14]) * Scale - Oz;
            }

            public void Triangle(ComApi.InwSimpleVertex v1, ComApi.InwSimpleVertex v2, ComApi.InwSimpleVertex v3)
            {
                double ax, ay, az, bx, by, bz, cx, cy, cz;
                World(v1, out ax, out ay, out az);
                World(v2, out bx, out by, out bz);
                World(v3, out cx, out cy, out cz);
                // libera los vértices COM de inmediato (si no, Navisworks se vuelve cada vez más lento)
                FreeCom(v1); FreeCom(v2); FreeCom(v3);
                // normal de la cara
                double ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
                double nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
                double len = Math.Sqrt(nx * nx + ny * ny + nz * nz);
                if (len < 1e-12) return; // triángulo degenerado
                nx /= len; ny /= len; nz /= len;
                int i1 = Add(ax, ay, az, nx, ny, nz), i2 = Add(bx, by, bz, nx, ny, nz), i3 = Add(cx, cy, cz, nx, ny, nz);
                Target.Idx.Add(i1); Target.Idx.Add(i2); Target.Idx.Add(i3);
                Triangles++;
            }

            // Navisworks (x, y, z) → glTF (x, z, −y); vértices compartidos (0.1 mm / normal 0.01)
            private int Add(double x, double y, double z, double nx, double ny, double nz)
            {
                VKey k;
                k.X = (int)Math.Round(x * 10000); k.Y = (int)Math.Round(z * 10000); k.Z = (int)Math.Round(-y * 10000);
                k.NX = (int)Math.Round(nx * 100); k.NY = (int)Math.Round(nz * 100); k.NZ = (int)Math.Round(-ny * 100);
                int i;
                if (Target.Map.TryGetValue(k, out i)) return i;
                i = Target.Pos.Count / 3;
                Target.Pos.Add((float)x); Target.Pos.Add((float)z); Target.Pos.Add((float)-y);
                Target.Nrm.Add((float)nx); Target.Nrm.Add((float)nz); Target.Nrm.Add((float)-ny);
                Target.Map[k] = i;
                return i;
            }

            public void Line(ComApi.InwSimpleVertex v1, ComApi.InwSimpleVertex v2) { FreeCom(v1); FreeCom(v2); }
            public void Point(ComApi.InwSimpleVertex v1) { FreeCom(v1); }
            public void SnapPoint(ComApi.InwSimpleVertex v1) { FreeCom(v1); }
        }

        // ------------------------------------------------------------------ propiedades
        private static string Prop(ModelItem it, string cat, string name)
        {
            try
            {
                DataProperty p = it.PropertyCategories.FindPropertyByDisplayName(cat, name);
                if (p == null || p.Value == null) return null;
                string s = p.Value.IsDisplayString ? p.Value.ToDisplayString() : p.Value.ToString();
                if (s != null && s.StartsWith("DisplayString:")) s = s.Substring(14);
                return string.IsNullOrEmpty(s) ? null : s.Trim();
            }
            catch { return null; }
        }

        private static void Free(object o)
        {
            IDisposable d = o as IDisposable;
            if (d != null) try { d.Dispose(); } catch { }
        }

        private static void FreeCom(object o)
        {
            if (o != null && System.Runtime.InteropServices.Marshal.IsComObject(o)) try { System.Runtime.InteropServices.Marshal.ReleaseComObject(o); } catch { }
        }

        private static string ElementIdOf(ModelItem it)
        {
            PropertyCategoryCollection cats = null;
            PropertyCategory pc = null;
            try
            {
                cats = it.PropertyCategories;
                pc = cats.FindCategoryByDisplayName("Element ID") ?? cats.FindCategoryByDisplayName("Id. de elemento");
                if (pc == null) return null;
                foreach (DataProperty p in pc.Properties)
                {
                    try
                    {
                        if (p.Value == null) continue;
                        string s = p.Value.IsDisplayString ? p.Value.ToDisplayString() : p.Value.ToString();
                        if (s != null && s.StartsWith("DisplayString:")) s = s.Substring(14);
                        if (!string.IsNullOrEmpty(s)) return s.Trim();
                    }
                    finally { Free(p); }
                }
            }
            catch { }
            finally { Free(pc); Free(cats); }
            return null;
        }

        /// <summary>Estado del recorrido: una sola pasada por el árbol, sin guardar ModelItem (Navisworks se vuelve lento si se acumulan).</summary>
        private class Ctx
        {
            public Collector Col;
            public List<Mat> Mats = new List<Mat>();
            public Dictionary<string, int> MatIdx = new Dictionary<string, int>();
            public List<Elem> Order = new List<Elem>();
            public Progress Prog;
            public int Visited, Geometries, ExpectedGeo = 0;
            public long FragSeen, FragUsed;
            public Dictionary<string, Prim> Targets = new Dictionary<string, Prim>();
            public List<PathRec> Recs = new List<PathRec>();
            public bool Cancel;
            public string Source;
        }

        private static Elem MakeElem(ModelItem it, string id, Ctx x)
        {
            Elem e = new Elem();
            e.ElementId = id;
            e.Name = it.DisplayName;
            if (string.IsNullOrEmpty(e.Name)) e.Name = it.ClassDisplayName ?? "Elemento";
            try { if (it.InstanceGuid != Guid.Empty) e.Guid = it.InstanceGuid.ToString(); } catch { }
            if (id != null)
            {
                e.Category = Prop(it, "Element", "Category") ?? Prop(it, "Elemento", "Categoría") ?? it.ClassDisplayName;
                e.Level = Prop(it, "Element", "Level") ?? Prop(it, "Elemento", "Nivel") ?? Prop(it, "Element", "Reference Level") ?? Prop(it, "Element", "Base Constraint");
            }
            else e.Category = it.ClassDisplayName;
            e.Source = x.Source;
            x.Order.Add(e);
            return e;
        }

        /// <summary>Recorre el árbol de arriba abajo: omite lo oculto, hereda el elemento (antecesor con Element ID) y genera la geometría al pasar.</summary>
        private static void Walk(ModelItem it, Elem owner, Ctx x)
        {
            if (x.Cancel || it.IsHidden) return;
            x.Visited++;
            if (x.Visited % 500 == 0)
            {
                double f = Math.Min(0.3, 0.3 * x.Visited / (x.Visited + 20000.0));
                if (!x.Prog.Update(f)) { x.Cancel = true; return; }
                if (x.Visited % 20000 == 0) { GC.Collect(); GC.WaitForPendingFinalizers(); }
                if (Trace != null && x.Visited % 10000 == 0) File.AppendAllText(Trace, DateTime.Now.ToString("HH:mm:ss") + " nodos " + x.Visited + " geo " + x.Geometries + " frag " + x.FragSeen + "/" + x.FragUsed + " tri " + x.Col.Triangles + "\r\n");
            }
            if (owner == null)
            {
                string id = ElementIdOf(it);
                if (id != null) owner = MakeElem(it, id, x);
            }
            if (it.HasGeometry)
            {
                x.Geometries++;
                Elem e = owner ?? MakeElem(it, null, x);
                AddGeometry(it, e, x);
            }
            // los hijos se leen primero (el enumerador usa el hermano anterior) y se liberan al terminar
            List<ModelItem> kids = new List<ModelItem>(it.Children);
            for (int i = 0; i < kids.Count; i++)
            {
                if (!x.Cancel) Walk(kids[i], owner, x);
                Free(kids[i]);
            }
        }

        private static void AddGeometry(ModelItem it, Elem e, Ctx x)
        {
            ModelGeometry g = it.Geometry;
            Color c = g.ActiveColor;
            float a = (float)(1.0 - g.ActiveTransparency);
            Free(g);
            string mk = Math.Round(c.R, 2) + "|" + Math.Round(c.G, 2) + "|" + Math.Round(c.B, 2) + "|" + Math.Round(a, 2);
            int mi;
            if (!x.MatIdx.TryGetValue(mk, out mi))
            {
                mi = x.Mats.Count;
                Mat m = new Mat(); m.R = (float)c.R; m.G = (float)c.G; m.B = (float)c.B; m.A = a;
                x.Mats.Add(m); x.MatIdx[mk] = mi;
            }
            Prim p;
            if (!e.Prims.TryGetValue(mi, out p)) { p = new Prim(); p.Material = mi; e.Prims[mi] = p; }
            // 1.ª pasada: solo se registra (la geometría se genera después, una vez por geometría compartida)
            ComApi.InwOaPath path = ComBridge.ToInwOaPath(it);
            string key = PathKey(path);
            if (x.Targets.ContainsKey(key)) { FreeCom(path); return; }
            x.Targets[key] = p;
            PathRec r = new PathRec(); r.Key = key; r.Path = path;
            x.Recs.Add(r);
        }

        private class PathRec { public string Key; public ComApi.InwOaPath Path; }

        private static string PathKey(ComApi.InwOaPath path)
        {
            Array a = (Array)(object)path.ArrayData;
            StringBuilder b = new StringBuilder();
            int lb = a.GetLowerBound(0);
            for (int i = 0; i < a.Length; i++) { if (i > 0) b.Append(','); b.Append(Convert.ToString(a.GetValue(lb + i), CultureInfo.InvariantCulture)); }
            return b.ToString();
        }

        /// <summary>
        /// 2.ª pasada: genera los triángulos. En Navisworks, los fragmentos de una geometría compartida (instancias)
        /// se devuelven todos juntos; se procesan de una vez y se asigna cada uno a su elemento (evita N²).
        /// </summary>
        private static bool GenerateAll(Ctx x)
        {
            HashSet<string> covered = new HashSet<string>();
            List<string> now = new List<string>();
            for (int i = 0; i < x.Recs.Count; i++)
            {
                PathRec r = x.Recs[i];
                if (i % 200 == 0)
                {
                    if (!x.Prog.Update(0.3 + 0.6 * i / x.Recs.Count)) { x.Cancel = true; return false; }
                    if (Trace != null && i % 5000 == 0) File.AppendAllText(Trace, DateTime.Now.ToString("HH:mm:ss") + " geometria " + i + "/" + x.Recs.Count + " frag " + x.FragSeen + "/" + x.FragUsed + " tri " + x.Col.Triangles + "\r\n");
                }
                if (covered.Contains(r.Key)) { FreeCom(r.Path); r.Path = null; continue; }
                now.Clear();
                object frags = r.Path.Fragments();
                foreach (ComApi.InwOaFragment3 frag in (System.Collections.IEnumerable)frags)
                {
                    x.FragSeen++;
                    ComApi.InwOaPath fp = frag.path;
                    string fk = PathKey(fp);
                    FreeCom(fp);
                    Prim t;
                    if (!covered.Contains(fk) && x.Targets.TryGetValue(fk, out t)) // instancia visible aún sin generar
                    {
                        ComApi.InwLTransform3f3 lt = (ComApi.InwLTransform3f3)(object)frag.GetLocalToWorldMatrix();
                        Array mx = (Array)(object)lt.Matrix;
                        for (int k = 0; k < 16; k++) x.Col.M[k] = Convert.ToDouble(mx.GetValue(mx.GetLowerBound(0) + k));
                        FreeCom(lt);
                        x.Col.Target = t;
                        x.FragUsed++;
                        frag.GenerateSimplePrimitives(ComApi.nwEVertexProperty.eNORMAL, x.Col);
                        now.Add(fk);
                    }
                    FreeCom(frag);
                }
                FreeCom(frags);
                FreeCom(r.Path); r.Path = null;
                covered.Add(r.Key);
                foreach (string k in now) covered.Add(k);
            }
            return true;
        }

        // ------------------------------------------------------------------ ejecución
        public override int Execute(params string[] parameters)
        {
            Document doc = Autodesk.Navisworks.Api.Application.ActiveDocument;
            bool silent = parameters != null && parameters.Length > 0 && !string.IsNullOrEmpty(parameters[0]);
            if (doc == null || doc.IsClear)
            {
                if (!silent) MessageBox.Show("Abre primero un modelo en Navisworks.", "BIM Loading · Exportar GLB", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return 0;
            }
            string outPath;
            bool onlySel = false;
            if (silent) { outPath = parameters[0]; Trace = outPath + ".trace"; }
            else
            {
                int selCount = doc.CurrentSelection.SelectedItems.Count;
                DialogResult scope = DialogResult.Yes;
                if (selCount > 0)
                {
                    scope = MessageBox.Show("Hay " + selCount + " elemento(s) seleccionado(s).\n\nSí = exportar SOLO la selección\nNo = exportar todo el modelo visible", "BIM Loading · Exportar GLB", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
                    if (scope == DialogResult.Cancel) return 0;
                    onlySel = scope == DialogResult.Yes;
                }
                SaveFileDialog dlg = new SaveFileDialog();
                dlg.Title = "Exportar GLB para la plataforma de coordinación";
                dlg.Filter = "Modelo GLB (*.glb)|*.glb";
                string fn = string.IsNullOrEmpty(doc.FileName) ? "Modelo" : Path.GetFileNameWithoutExtension(doc.FileName);
                dlg.FileName = fn + ".glb";
                if (!string.IsNullOrEmpty(doc.FileName)) dlg.InitialDirectory = Path.GetDirectoryName(doc.FileName);
                if (dlg.ShowDialog() != DialogResult.OK) return 0;
                outPath = dlg.FileName;
            }

            DateTime t0 = DateTime.Now;
            Progress prog = Autodesk.Navisworks.Api.Application.BeginProgress("BIM Loading · Exportar GLB", "Leyendo geometría…");
            string report;
            try
            {
                report = Export(doc, outPath, onlySel, prog);
            }
            catch (Exception ex)
            {
                report = null;
                Autodesk.Navisworks.Api.Application.EndProgress();
                if (silent) File.WriteAllText(outPath + ".log", "ERROR: " + ex);
                else MessageBox.Show("No se pudo exportar:\n" + ex.Message, "BIM Loading · Exportar GLB", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 0;
            }
            Autodesk.Navisworks.Api.Application.EndProgress();
            if (report == null) return 0; // cancelado
            report += "\nTiempo: " + (DateTime.Now - t0).TotalSeconds.ToString("0.0") + " s";
            if (silent) File.WriteAllText(outPath + ".log", report);
            else MessageBox.Show(report, "BIM Loading · Exportar GLB", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return 0;
        }

        private static string Trace;
        private static string Export(Document doc, string outPath, bool onlySel, Progress prog)
        {
            if (Trace != null) File.AppendAllText(Trace, DateTime.Now.ToString("HH:mm:ss") + " inicio\r\n");
            double scale = UnitConversion.ScaleFactor(doc.Units, Units.Meters);

            // origen: centro de la caja del modelo (redondeado al metro) → precisión float32 en los vértices
            BoundingBox3D bb = doc.GetBoundingBox(true);
            double ox = Math.Round((bb.Min.X + bb.Max.X) / 2 * scale), oy = Math.Round((bb.Min.Y + bb.Max.Y) / 2 * scale), oz = Math.Round(bb.Min.Z * scale);

            Ctx x = new Ctx();
            x.Prog = prog;
            x.Col = new Collector();
            x.Col.Scale = scale; x.Col.Ox = ox; x.Col.Oy = oy; x.Col.Oz = oz;
            ComApi.InwOpState10 state = ComBridge.State;
            if (onlySel)
            {
                foreach (ModelItem r in doc.CurrentSelection.SelectedItems)
                {
                    bool hid = false; Elem own = null;
                    for (ModelItem a2 = r.Parent; a2 != null; a2 = a2.Parent)
                    {
                        if (a2.IsHidden) hid = true;
                        if (own == null) { string id = ElementIdOf(a2); if (id != null) own = MakeElem(a2, id, x); }
                        if (a2.Parent == null) x.Source = a2.DisplayName;
                    }
                    if (!hid) Walk(r, own, x);
                    if (x.Cancel) return null;
                }
            }
            else
                foreach (ModelItem r in doc.Models.RootItems)
                {
                    x.Source = r.DisplayName;
                    Walk(r, null, x);
                    if (x.Cancel) return null;
                }
            if (Trace != null) File.AppendAllText(Trace, DateTime.Now.ToString("HH:mm:ss") + " fin recorrido: nodos " + x.Visited + " geo " + x.Geometries + "\r\n");
            if (!GenerateAll(x)) return null;
            if (Trace != null) File.AppendAllText(Trace, DateTime.Now.ToString("HH:mm:ss") + " fin geometria: nodos " + x.Visited + " geo " + x.Geometries + "\r\n");
            if (x.Geometries == 0) throw new Exception("No hay elementos visibles con geometría para exportar.");
            List<Elem> order = x.Order;
            List<Mat> mats = x.Mats;
            Collector col = x.Col;
            prog.Update(0.92);

            long bytes = WriteGlb(outPath, doc, order, mats, ox, oy, oz);
            int withId = 0;
            foreach (Elem e in order) if (e.ElementId != null) withId++;
            string mb = (bytes / 1048576.0).ToString("0.0", CultureInfo.InvariantCulture);
            string s = "GLB exportado:\n" + outPath + "\n\nTamaño: " + mb + " MB\nElementos: " + order.Count + " (" + withId + " con Element ID)\nTriángulos: " + col.Triangles.ToString("N0") + "\nOrigen (m): " + ox + ", " + oy + ", " + oz;
            if (bytes > 50L * 1048576) s += "\n\nAVISO: pasa de 50 MB (límite por modelo en la plataforma). Exporta por partes (selecciona y exporta solo la selección) u oculta lo que no necesites.";
            return s;
        }

        private static bool SamePath(Array a, Array b)
        {
            if (a.Length != b.Length) return false;
            int la = a.GetLowerBound(0), lb = b.GetLowerBound(0);
            for (int i = 0; i < a.Length; i++) if (!Equals(a.GetValue(la + i), b.GetValue(lb + i))) return false;
            return true;
        }

        // ------------------------------------------------------------------ escritura GLB (glTF 2.0 binario)
        private static string J(string s)
        {
            if (s == null) return "null";
            StringBuilder b = new StringBuilder("\"");
            foreach (char ch in s)
            {
                if (ch == '"') b.Append("\\\"");
                else if (ch == '\\') b.Append("\\\\");
                else if (ch < 32) b.Append("\\u").Append(((int)ch).ToString("x4"));
                else b.Append(ch);
            }
            return b.Append('"').ToString();
        }

        private static string F(double v) { return v.ToString("R", CultureInfo.InvariantCulture); }

        private static long WriteGlb(string outPath, Document doc, List<Elem> elems, List<Mat> mats, double ox, double oy, double oz)
        {
            MemoryStream bin = new MemoryStream();
            BinaryWriter bw = new BinaryWriter(bin);
            StringBuilder views = new StringBuilder(), accs = new StringBuilder(), meshes = new StringBuilder(), nodes = new StringBuilder();
            int nViews = 0, nAcc = 0, nMesh = 0;
            List<int> children = new List<int>();

            Func<int, int, int> view = delegate (int len, int target)
            {
                // bufferView alineado a 4 bytes
                int off = (int)bin.Position - len;
                if (views.Length > 0) views.Append(',');
                views.Append("{\"buffer\":0,\"byteOffset\":").Append(off).Append(",\"byteLength\":").Append(len).Append(",\"target\":").Append(target).Append('}');
                while (bin.Position % 4 != 0) bw.Write((byte)0);
                return nViews++;
            };

            int nodeIndex = 1; // 0 = raíz
            foreach (Elem e in elems)
            {
                StringBuilder prims = new StringBuilder();
                foreach (Prim p in e.Prims.Values)
                {
                    if (p.Idx.Count == 0) continue;
                    int vc = p.Pos.Count / 3;
                    float[] mn = { float.MaxValue, float.MaxValue, float.MaxValue }, mxv = { float.MinValue, float.MinValue, float.MinValue };
                    for (int i = 0; i < p.Pos.Count; i++)
                    {
                        float v = p.Pos[i]; bw.Write(v);
                        if (v < mn[i % 3]) mn[i % 3] = v;
                        if (v > mxv[i % 3]) mxv[i % 3] = v;
                    }
                    int vPos = view(p.Pos.Count * 4, 34962);
                    foreach (float v in p.Nrm) bw.Write(v);
                    int vNrm = view(p.Nrm.Count * 4, 34962);
                    bool small = vc < 65536;
                    foreach (int i in p.Idx) { if (small) bw.Write((ushort)i); else bw.Write((uint)i); }
                    int vIdx = view(p.Idx.Count * (small ? 2 : 4), 34963);

                    if (accs.Length > 0) accs.Append(',');
                    accs.Append("{\"bufferView\":").Append(vPos).Append(",\"componentType\":5126,\"count\":").Append(vc).Append(",\"type\":\"VEC3\",\"min\":[")
                        .Append(F(mn[0])).Append(',').Append(F(mn[1])).Append(',').Append(F(mn[2])).Append("],\"max\":[")
                        .Append(F(mxv[0])).Append(',').Append(F(mxv[1])).Append(',').Append(F(mxv[2])).Append("]}");
                    int aPos = nAcc++;
                    accs.Append(",{\"bufferView\":").Append(vNrm).Append(",\"componentType\":5126,\"count\":").Append(vc).Append(",\"type\":\"VEC3\"}");
                    int aNrm = nAcc++;
                    accs.Append(",{\"bufferView\":").Append(vIdx).Append(",\"componentType\":").Append(small ? 5123 : 5125).Append(",\"count\":").Append(p.Idx.Count).Append(",\"type\":\"SCALAR\"}");
                    int aIdx = nAcc++;
                    if (prims.Length > 0) prims.Append(',');
                    prims.Append("{\"attributes\":{\"POSITION\":").Append(aPos).Append(",\"NORMAL\":").Append(aNrm).Append("},\"indices\":").Append(aIdx).Append(",\"material\":").Append(p.Material).Append('}');
                }
                if (prims.Length == 0) continue;
                string nodeName = e.ElementId != null ? e.Name + " [" + e.ElementId + "]" : e.Name;
                if (meshes.Length > 0) meshes.Append(',');
                meshes.Append("{\"name\":").Append(J(nodeName)).Append(",\"primitives\":[").Append(prims).Append("]}");
                nodes.Append(",{\"name\":").Append(J(nodeName)).Append(",\"mesh\":").Append(nMesh++).Append(",\"extras\":{");
                nodes.Append("\"elementid\":").Append(J(e.ElementId ?? ""));
                if (e.Guid != null) nodes.Append(",\"guid\":").Append(J(e.Guid));
                if (e.Category != null) nodes.Append(",\"category\":").Append(J(e.Category));
                if (e.Level != null) nodes.Append(",\"level\":").Append(J(e.Level));
                if (e.Source != null) nodes.Append(",\"archivo\":").Append(J(e.Source));
                nodes.Append("}}");
                children.Add(nodeIndex++);
            }

            StringBuilder mat = new StringBuilder();
            for (int i = 0; i < mats.Count; i++)
            {
                Mat m = mats[i];
                if (i > 0) mat.Append(',');
                mat.Append("{\"pbrMetallicRoughness\":{\"baseColorFactor\":[").Append(F(m.R)).Append(',').Append(F(m.G)).Append(',').Append(F(m.B)).Append(',').Append(F(m.A))
                    .Append("],\"metallicFactor\":0,\"roughnessFactor\":0.85},\"doubleSided\":true");
                if (m.A < 0.99f) mat.Append(",\"alphaMode\":\"BLEND\"");
                mat.Append('}');
            }

            string rootName = string.IsNullOrEmpty(doc.FileName) ? "Modelo" : Path.GetFileName(doc.FileName);
            StringBuilder js = new StringBuilder();
            js.Append("{\"asset\":{\"version\":\"2.0\",\"generator\":\"BIM Loading · Exportar GLB (Navisworks)\"},\"scene\":0,");
            js.Append("\"scenes\":[{\"nodes\":[0],\"extras\":{\"origen\":\"navisworks\",\"unidades\":\"m\",\"origen_m\":[").Append(F(ox)).Append(',').Append(F(oy)).Append(',').Append(F(oz)).Append("]}}],");
            js.Append("\"nodes\":[{\"name\":").Append(J(rootName)).Append(",\"translation\":[").Append(F(ox)).Append(',').Append(F(oz)).Append(',').Append(F(-oy)).Append("],\"children\":[").Append(string.Join(",", children)).Append("]}").Append(nodes).Append("],");
            js.Append("\"meshes\":[").Append(meshes).Append("],");
            js.Append("\"materials\":[").Append(mat).Append("],");
            js.Append("\"accessors\":[").Append(accs).Append("],");
            js.Append("\"bufferViews\":[").Append(views).Append("],");
            js.Append("\"buffers\":[{\"byteLength\":").Append(bin.Length).Append("}]}");

            byte[] json = Encoding.UTF8.GetBytes(js.ToString());
            int jsonPad = (4 - json.Length % 4) % 4;
            long binLen = bin.Length;
            using (FileStream fs = new FileStream(outPath, FileMode.Create, FileAccess.Write))
            using (BinaryWriter w = new BinaryWriter(fs))
            {
                long total = 12 + 8 + json.Length + jsonPad + 8 + binLen;
                w.Write(0x46546C67u); w.Write(2u); w.Write((uint)total);
                w.Write((uint)(json.Length + jsonPad)); w.Write(0x4E4F534Au);
                w.Write(json); for (int i = 0; i < jsonPad; i++) w.Write((byte)0x20);
                w.Write((uint)binLen); w.Write(0x004E4942u);
                bin.Position = 0; bin.CopyTo(fs);
                return total;
            }
        }
    }
}
