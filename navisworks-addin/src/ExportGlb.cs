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
    [AddInPlugin(AddInLocation.None)] // solo en la pestaña «BIM Loading» (no en «Tool add-ins»)
    public class ExportGlbPlugin : AddInPlugin
    {
        // ------------------------------------------------------------------ datos
        private class Prim
        {
            public int Material;
            public Elem Owner;
            public List<float> Pos = new List<float>();
            public List<float> Nrm = new List<float>();
            public List<int> Idx = new List<int>();
            public Dictionary<VKey, int> Map = new Dictionary<VKey, int>();
        }

        private class Elem
        {
            public string Name, ElementId, Guid, Category, Level, Source;
            public Dictionary<int, Prim> Prims = new Dictionary<int, Prim>();
            public long Simplified; // triángulos originales si se exportó como caja
            public long Tris;       // triángulos generados hasta ahora
            public bool Over;       // pasó el límite: no se generan más fragmentos (se exporta como caja)
        }

        /// <summary>Límite por elemento: los más pesados (p. ej. todo el armado como un «Composite») dejan de
        /// generarse al pasarlo y se exportan como su caja. Antes se generaban completos (millones de triángulos,
        /// varios minutos) y luego se descartaban.</summary>
        private const long MaxTriPerElement = 1500000;

        /// <summary>Caja (12 triángulos) con normales por cara.</summary>
        private static Prim BoxPrim(float[] mn, float[] mx, int mat)
        {
            Prim p = new Prim(); p.Material = mat;
            float[][] f = {
                new float[] { 1, 0, 0 }, new float[] { -1, 0, 0 }, new float[] { 0, 1, 0 },
                new float[] { 0, -1, 0 }, new float[] { 0, 0, 1 }, new float[] { 0, 0, -1 } };
            foreach (float[] n in f)
            {
                int ax = n[0] != 0 ? 0 : n[1] != 0 ? 1 : 2, u = (ax + 1) % 3, v = (ax + 2) % 3;
                float c = (n[ax] > 0 ? mx : mn)[ax];
                int start = p.Pos.Count / 3;
                float[][] uv = { new float[] { mn[u], mn[v] }, new float[] { mx[u], mn[v] }, new float[] { mx[u], mx[v] }, new float[] { mn[u], mx[v] } };
                foreach (float[] q in uv)
                {
                    float[] pt = new float[3]; pt[ax] = c; pt[u] = q[0]; pt[v] = q[1];
                    p.Pos.Add(pt[0]); p.Pos.Add(pt[1]); p.Pos.Add(pt[2]);
                    p.Nrm.Add(n[0]); p.Nrm.Add(n[1]); p.Nrm.Add(n[2]);
                }
                p.Idx.Add(start); p.Idx.Add(start + 1); p.Idx.Add(start + 2);
                p.Idx.Add(start); p.Idx.Add(start + 2); p.Idx.Add(start + 3);
            }
            return p;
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

            private void Normal(ComApi.InwSimpleVertex v, out double x, out double y, out double z)
            {
                x = y = z = 0;
                try
                {
                    object o = v.normal;
                    Array n = o as Array;
                    if (n == null || n.Length < 3) return;
                    double lx = At(n, 0), ly = At(n, 1), lz = At(n, 2);
                    x = M[0] * lx + M[4] * ly + M[8] * lz;
                    y = M[1] * lx + M[5] * ly + M[9] * lz;
                    z = M[2] * lx + M[6] * ly + M[10] * lz;
                    double l = Math.Sqrt(x * x + y * y + z * z);
                    if (l < 1e-9) { x = y = z = 0; return; }
                    x /= l; y /= l; z /= l;
                }
                catch { x = y = z = 0; }
            }

            public void Triangle(ComApi.InwSimpleVertex v1, ComApi.InwSimpleVertex v2, ComApi.InwSimpleVertex v3)
            {
                double ax, ay, az, bx, by, bz, cx, cy, cz;
                World(v1, out ax, out ay, out az);
                World(v2, out bx, out by, out bz);
                World(v3, out cx, out cy, out cz);
                double n1x, n1y, n1z, n2x, n2y, n2z, n3x, n3y, n3z;
                Normal(v1, out n1x, out n1y, out n1z);
                Normal(v2, out n2x, out n2y, out n2z);
                Normal(v3, out n3x, out n3y, out n3z);
                // libera los vértices COM de inmediato (si no, Navisworks se vuelve cada vez más lento)
                FreeCom(v1); FreeCom(v2); FreeCom(v3);
                // normal de la cara (si Navisworks no da normales por vértice)
                double ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
                double nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
                double len = Math.Sqrt(nx * nx + ny * ny + nz * nz);
                if (len < 1e-12) return; // triángulo degenerado
                nx /= len; ny /= len; nz /= len;
                if (n1x == 0 && n1y == 0 && n1z == 0) { n1x = nx; n1y = ny; n1z = nz; }
                if (n2x == 0 && n2y == 0 && n2z == 0) { n2x = nx; n2y = ny; n2z = nz; }
                if (n3x == 0 && n3y == 0 && n3z == 0) { n3x = nx; n3y = ny; n3z = nz; }
                int i1 = Add(ax, ay, az, n1x, n1y, n1z), i2 = Add(bx, by, bz, n2x, n2y, n2z), i3 = Add(cx, cy, cz, n3x, n3y, n3z);
                Target.Idx.Add(i1); Target.Idx.Add(i2); Target.Idx.Add(i3);
                Triangles++;
                if (Target.Owner != null) Target.Owner.Tris++;
            }

            // Navisworks (x, y, z) → glTF (x, z, −y); vértices compartidos (0.5 mm / normal ≈ 3°)
            private int Add(double x, double y, double z, double nx, double ny, double nz)
            {
                VKey k;
                k.X = (int)Math.Round(x * 2000); k.Y = (int)Math.Round(z * 2000); k.Z = (int)Math.Round(-y * 2000);
                k.NX = (int)Math.Round(nx * 20); k.NY = (int)Math.Round(nz * 20); k.NZ = (int)Math.Round(-ny * 20);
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
        internal static string Prop(ModelItem it, string cat, string name)
        {
            try
            {
                DataProperty p = it.PropertyCategories.FindPropertyByDisplayName(cat, name);
                if (p == null || p.Value == null) return null;
                string s;
                if (p.Value.IsDisplayString) s = p.Value.ToDisplayString();
                else if (p.Value.IsNamedConstant) s = p.Value.ToNamedConstant().DisplayName;
                else s = p.Value.ToString();
                if (s != null && s.StartsWith("DisplayString:")) s = s.Substring(14);
                // «LcRevitElement(Level "NIVEL 1", #927266)» → «NIVEL 1»
                if (s != null) { int q1 = s.IndexOf('"'), q2 = s.LastIndexOf('"'); if (s.Contains("LcRevit") && q1 >= 0 && q2 > q1) s = s.Substring(q1 + 1, q2 - q1 - 1); }
                return string.IsNullOrEmpty(s) ? null : s.Trim();
            }
            catch { return null; }
        }

        internal static void Free(object o)
        {
            IDisposable d = o as IDisposable;
            if (d != null) try { d.Dispose(); } catch { }
        }

        private static void FreeCom(object o)
        {
            if (o != null && System.Runtime.InteropServices.Marshal.IsComObject(o)) try { System.Runtime.InteropServices.Marshal.ReleaseComObject(o); } catch { }
        }

        internal static string ElementIdOf(ModelItem it)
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
            public long FragSeen, FragUsed, FragSkipped;
            public Dictionary<string, Prim> Targets = new Dictionary<string, Prim>();
            public Dictionary<string, Elem> ById = new Dictionary<string, Elem>();
            public List<PathRec> Recs = new List<PathRec>();
            public bool Cancel;
            public string Source;
        }

        private static Elem MakeElem(ModelItem it, string id, Ctx x)
        {
            // un mismo Element ID (en el mismo archivo) = un solo elemento, aunque Navisworks lo reparta en varios nodos
            Elem e;
            string k = id != null ? x.Source + "|" + id : null;
            if (k != null && x.ById.TryGetValue(k, out e)) return e;
            e = new Elem();
            if (k != null) x.ById[k] = e;
            e.ElementId = id;
            e.Name = it.DisplayName;
            if (string.IsNullOrEmpty(e.Name))
            {
                string pn = null;
                try { ModelItem par = it.Parent; if (par != null) { pn = par.DisplayName; Free(par); } } catch { }
                e.Name = !string.IsNullOrEmpty(pn) ? pn : (it.ClassDisplayName ?? "Elemento");
            }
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

        private static Elem MakeSub(ModelItem it, Elem parent, string guid, Ctx x)
        {
            Elem e;
            string k = x.Source + "|g:" + guid;
            if (x.ById.TryGetValue(k, out e)) return e;
            e = new Elem();
            x.ById[k] = e;
            e.ElementId = parent.ElementId;
            e.Guid = guid;
            e.Name = !string.IsNullOrEmpty(it.DisplayName) ? it.DisplayName : parent.Name;
            e.Category = parent.Category;
            e.Level = parent.Level;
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
            // el elemento es el antecesor MÁS CERCANO con Element ID (los niveles de Revit también tienen Element ID)
            {
                string id = ElementIdOf(it);
                // los subnodos «Composite» repiten el Element ID de su elemento: se quedan en el mismo
                if (id != null && (owner == null || owner.ElementId != id)) owner = MakeElem(it, id, x);
                else if (owner != null)
                {
                    // subelemento con GUID propio (p. ej. columnas o registros de un grupo / familia anidada que
                    // Navisworks cuelga de un mismo Element ID): es un elemento aparte, como en el clash de Navisworks
                    string g = null;
                    try { if (it.InstanceGuid != Guid.Empty) g = it.InstanceGuid.ToString(); } catch { }
                    if (g != null && !string.Equals(g, owner.Guid, StringComparison.OrdinalIgnoreCase)) owner = MakeSub(it, owner, g, x);
                }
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
            if (!e.Prims.TryGetValue(mi, out p)) { p = new Prim(); p.Material = mi; p.Owner = e; e.Prims[mi] = p; }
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
                    if (!covered.Contains(fk) && x.Targets.TryGetValue(fk, out t) && t.Owner != null && t.Owner.Tris > MaxTriPerElement)
                    {
                        // elemento que ya pasó el límite: no se genera (ahorra minutos en armados completos)
                        t.Owner.Over = true;
                        x.FragSkipped++;
                        now.Add(fk);
                    }
                    else if (!covered.Contains(fk) && x.Targets.TryGetValue(fk, out t)) // instancia visible aún sin generar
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
            List<ModelItem> roots = null;   // null = todos los modelos
            bool separate = false;
            double cell = 0.01; // simplificación: tamaño de celda en m (0 = exacta)
            if (silent)
            {
                outPath = parameters[0]; Trace = outPath + ".trace";
                if (parameters.Length > 1) { double mm; if (double.TryParse(parameters[1], NumberStyles.Float, CultureInfo.InvariantCulture, out mm)) cell = mm / 1000.0; }
            }
            else
            {
                int selCount = doc.CurrentSelection.SelectedItems.Count;
                if (!AskOptions(doc, selCount, out onlySel, out cell, out roots, out separate)) return 0;
                if (separate)
                {
                    FolderBrowserDialog fb = new FolderBrowserDialog();
                    fb.Description = "Carpeta donde se guardará un GLB por cada modelo";
                    if (!string.IsNullOrEmpty(doc.FileName)) fb.SelectedPath = Path.GetDirectoryName(doc.FileName);
                    if (fb.ShowDialog() != DialogResult.OK) return 0;
                    outPath = fb.SelectedPath;
                    goto ready;
                }
                SaveFileDialog dlg = new SaveFileDialog();
                dlg.Title = "Exportar GLB para la plataforma de coordinación";
                dlg.Filter = "Modelo GLB (*.glb)|*.glb";
                // un solo modelo: el GLB lleva el nombre de su NWC; varios juntos: el del archivo abierto (NWF / NWD)
                List<ModelItem> one = roots;
                if (one == null && !onlySel) { one = new List<ModelItem>(); foreach (ModelItem r in doc.Models.RootItems) one.Add(r); }
                if (onlySel)
                {
                    // «Solo la selección»: si todo lo seleccionado es de un mismo modelo, el GLB lleva el nombre de su NWC
                    one = new List<ModelItem>();
                    HashSet<string> seen = new HashSet<string>();
                    foreach (ModelItem it in doc.CurrentSelection.SelectedItems)
                    {
                        ModelItem top = it;
                        while (top.Parent != null) top = top.Parent;
                        if (seen.Add(ModelName(doc, top))) one.Add(top);
                        if (one.Count > 1) break;
                    }
                }
                string fn = one != null && one.Count == 1 ? ModelName(doc, one[0]) : string.IsNullOrEmpty(doc.FileName) ? "Modelo" : Path.GetFileNameWithoutExtension(doc.FileName);
                dlg.FileName = fn + ".glb";
                if (!string.IsNullOrEmpty(doc.FileName)) dlg.InitialDirectory = Path.GetDirectoryName(doc.FileName);
                if (dlg.ShowDialog() != DialogResult.OK) return 0;
                outPath = dlg.FileName;
            }
        ready:
            Cell = cell;

            DateTime t0 = DateTime.Now;
            Progress prog = Autodesk.Navisworks.Api.Application.BeginProgress("BIM Loading · Exportar GLB", "Leyendo geometría…");
            string report;
            try
            {
                if (separate)
                {
                    StringBuilder all = new StringBuilder();
                    for (int i = 0; i < roots.Count; i++)
                    {
                        string file = Path.Combine(outPath, ModelName(doc, roots[i]) + ".glb");
                        prog.Update(0);
                        string r1 = Export(doc, file, false, new List<ModelItem> { roots[i] }, prog);
                        if (r1 == null) { report = null; goto done; }
                        all.Append("━━ Modelo " + (i + 1) + " de " + roots.Count + ": " + roots[i].DisplayName + "\n").Append(r1).Append("\n\n");
                    }
                    report = all.ToString().TrimEnd();
                }
                else report = Export(doc, outPath, onlySel, roots, prog);
            done:;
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

        /// <summary>Exporta todo lo visible a GLB para «Publicar ronda» (sin ventanas). Devuelve los archivos
        /// generados (uno, o varias «_parteN» si el modelo es muy grande); null si se canceló.</summary>
        internal static List<string> ExportForPublish(Document doc, string outPath, double cell, Progress prog, out string report)
        {
            return ExportForPublish(doc, outPath, cell, null, false, prog, out report);
        }

        /// <summary>Igual, con los modelos elegidos (null = todos) juntos en un GLB o uno por modelo.</summary>
        internal static List<string> ExportForPublish(Document doc, string outPath, double cell, List<ModelItem> roots, bool separate, Progress prog, out string report)
        {
            Cell = cell;
            // registro de tiempos de cada exportación (para revisar qué modelo tarda): %TEMP%\bl_addin\publicar_*.trace
            try
            {
                string td = Path.Combine(Path.GetTempPath(), "bl_addin");
                Directory.CreateDirectory(td);
                Trace = Path.Combine(td, "publicar_" + Path.GetFileNameWithoutExtension(outPath) + ".trace");
                File.WriteAllText(Trace, "");
            }
            catch { Trace = null; }
            if (separate && roots != null && roots.Count > 1)
            {
                List<string> all = new List<string>();
                StringBuilder rep = new StringBuilder();
                string dir0 = Path.GetDirectoryName(outPath);
                foreach (ModelItem r in roots)
                {
                    string one;
                    List<string> f1 = ExportForPublish(doc, Path.Combine(dir0, ModelName(doc, r) + ".glb"), cell, new List<ModelItem> { r }, false, prog, out one);
                    if (f1 == null) { report = null; return null; }
                    all.AddRange(f1);
                    rep.Append(r.DisplayName).Append(": ").Append(one).Append("\n");
                }
                report = rep.ToString();
                return all;
            }
            report = Export(doc, outPath, false, roots, prog);
            if (report == null) return null;
            List<string> files = new List<string>();
            if (File.Exists(outPath)) files.Add(outPath);
            string dir = Path.GetDirectoryName(outPath), stem = Path.GetFileNameWithoutExtension(outPath);
            for (int i = 1; File.Exists(Path.Combine(dir, stem + "_parte" + i + ".glb")); i++) files.Add(Path.Combine(dir, stem + "_parte" + i + ".glb"));
            return files;
        }

        /// <summary>Nombre del archivo del modelo en Navisworks (el NWC / NWD / IFC cargado), sin extensión.</summary>
        internal static string ModelName(Document doc, ModelItem root)
        {
            string f = null;
            try
            {
                foreach (Model m in doc.Models)
                {
                    ModelItem ri = m.RootItem;
                    if (ri != null && (ri.Equals(root) || (ri.DisplayName == root.DisplayName && ri.InstanceGuid == root.InstanceGuid)))
                    { f = !string.IsNullOrEmpty(m.FileName) ? m.FileName : m.SourceFileName; break; }
                }
            }
            catch { }
            return SafeName(!string.IsNullOrEmpty(f) ? Path.GetFileName(f) : root.DisplayName);
        }

        internal static string SafeName(string s)
        {
            string n = Path.GetFileNameWithoutExtension(s ?? "Modelo");
            StringBuilder b = new StringBuilder();
            foreach (char c in n) b.Append(Array.IndexOf(Path.GetInvalidFileNameChars(), c) >= 0 ? '_' : c);
            string r = b.ToString().Trim();
            return r.Length == 0 ? "Modelo" : r;
        }

        /// <summary>Lista de modelos (archivos cargados en Navisworks) con casillas y la opción juntos / por separado.</summary>
        internal static void ModelPicker(Document doc, Control parent, int x, int y, int w, int h, out CheckedListBox list, out RadioButton together, out RadioButton apart)
        {
            // fila de botones: Todos / Ninguno (la lista queda debajo; ocupa h + 28 de alto)
            Button bAll = new Button(); bAll.Text = "Seleccionar todos"; bAll.SetBounds(x, y, 130, 24);
            Button bNone = new Button(); bNone.Text = "Ninguno"; bNone.SetBounds(x + 136, y, 90, 24);
            Label tip = new Label(); tip.Text = "Shift + clic: marca un rango"; tip.SetBounds(x + 234, y + 4, w - 234, 18); tip.ForeColor = System.Drawing.Color.DimGray;
            CheckedListBox cl = new CheckedListBox(); cl.SetBounds(x, y + 28, w, h); cl.CheckOnClick = true;
            foreach (ModelItem r in doc.Models.RootItems) cl.Items.Add(r.DisplayName, true);
            RadioButton rt = new RadioButton(); rt.Text = "Juntos en un solo GLB"; rt.SetBounds(x, y + 28 + h + 4, 200, 22); rt.Checked = true;
            RadioButton ra = new RadioButton(); ra.Text = "Por separado (un GLB por modelo)"; ra.SetBounds(x + 210, y + 28 + h + 4, w - 210, 22);
            bool bulk = false;
            int last = -1;
            EventHandler upd = delegate { bool two = cl.CheckedItems.Count >= 2 && cl.Enabled; rt.Enabled = two; ra.Enabled = two; };
            cl.ItemCheck += delegate (object sender, ItemCheckEventArgs e)
            {
                if (bulk) return;
                int from = last, to = e.Index;
                bool shift = (Control.ModifierKeys & Keys.Shift) == Keys.Shift;
                bool val = e.NewValue == CheckState.Checked;
                last = e.Index;
                if (!cl.IsHandleCreated) return; // marcado desde el código antes de mostrar la ventana
                cl.BeginInvoke((MethodInvoker)delegate
                {
                    if (shift && from >= 0 && from != to)
                    {
                        bulk = true;
                        for (int i = Math.Min(from, to); i <= Math.Max(from, to); i++) cl.SetItemChecked(i, val);
                        bulk = false;
                    }
                    upd(null, null);
                });
            };
            EventHandler setAll = delegate (object sender, EventArgs e2)
            {
                bool on = sender == bAll;
                bulk = true;
                for (int i = 0; i < cl.Items.Count; i++) cl.SetItemChecked(i, on);
                bulk = false;
                upd(null, null);
            };
            bAll.Click += setAll; bNone.Click += setAll;
            cl.EnabledChanged += delegate { bAll.Enabled = cl.Enabled; bNone.Enabled = cl.Enabled; upd(null, null); };
            parent.Controls.AddRange(new Control[] { bAll, bNone, tip, cl, rt, ra });
            upd(null, null);
            list = cl; together = rt; apart = ra;
        }

        internal static List<ModelItem> CheckedRoots(Document doc, CheckedListBox cl)
        {
            List<ModelItem> all = new List<ModelItem>();
            foreach (ModelItem r in doc.Models.RootItems) all.Add(r);
            List<ModelItem> res = new List<ModelItem>();
            foreach (int i in cl.CheckedIndices) if (i < all.Count) res.Add(all[i]);
            return res;
        }

        private static double Cell = 0.01;
        private static bool Quant = true;
        private static long OptTris;

        /// <summary>Ventana de opciones: modelos, alcance y calidad (simplificación).</summary>
        private static bool AskOptions(Document doc, int selCount, out bool onlySel, out double cell, out List<ModelItem> roots, out bool separate)
        {
            int nModels = 0;
            foreach (ModelItem r in doc.Models.RootItems) nModels++;
            int lh = Math.Min(160, Math.Max(44, nModels * 17 + 6));
            Form f = new Form();
            f.Text = "BIM Loading · Exportar GLB";
            f.FormBorderStyle = FormBorderStyle.FixedDialog; f.StartPosition = FormStartPosition.CenterScreen;
            f.MinimizeBox = false; f.MaximizeBox = false;
            f.Font = new System.Drawing.Font("Segoe UI", 9f);
            GroupBox g1 = new GroupBox(); g1.Text = "Qué exportar"; g1.SetBounds(12, 10, 446, 132 + lh);
            RadioButton rAll = new RadioButton(); rAll.Text = "Modelos (lo oculto no se exporta):"; rAll.SetBounds(12, 20, 420, 22); rAll.Checked = true;
            CheckedListBox cl; RadioButton rTog, rSep;
            ModelPicker(doc, g1, 30, 44, 400, lh, out cl, out rTog, out rSep);
            RadioButton rSel = new RadioButton(); rSel.Text = "Solo la selección (" + selCount + " elemento(s))"; rSel.SetBounds(12, 102 + lh, 420, 22); rSel.Enabled = selCount > 0;
            g1.Controls.AddRange(new Control[] { rAll, rSel });
            EventHandler mode = delegate { bool m = rAll.Checked; cl.Enabled = m; if (!m) { rTog.Enabled = false; rSep.Enabled = false; } else { bool two = cl.CheckedItems.Count >= 2; rTog.Enabled = two; rSep.Enabled = two; } };
            rAll.CheckedChanged += mode; rSel.CheckedChanged += mode;
            int dy = g1.Bottom - 84;
            GroupBox g2 = new GroupBox(); g2.Text = "Calidad (tamaño del archivo)"; g2.SetBounds(12, 92 + dy, 446, 150);
            RadioButton q0 = new RadioButton(); q0.Text = "Exacta — geometría completa (archivo más pesado)"; q0.SetBounds(12, 20, 420, 22);
            RadioButton q1 = new RadioButton(); q1.Text = "Media — simplifica detalles menores de 1 cm (recomendada)"; q1.SetBounds(12, 44, 420, 22); q1.Checked = true;
            RadioButton q2 = new RadioButton(); q2.Text = "Ligera — simplifica detalles menores de 3 cm"; q2.SetBounds(12, 68, 420, 22);
            RadioButton q3 = new RadioButton(); q3.Text = "Muy ligera — simplifica detalles menores de 10 cm"; q3.SetBounds(12, 92, 420, 22);
            Label note = new Label(); note.Text = "Tornillos, roscas, perfiles curvos y lámina se reducen; las cajas y muros quedan exactos."; note.SetBounds(12, 118, 425, 22); note.ForeColor = System.Drawing.Color.DimGray;
            g2.Controls.AddRange(new Control[] { q0, q1, q2, q3, note });
            Button ok = new Button(); ok.Text = "Exportar…"; ok.SetBounds(250, 256 + dy, 100, 30);
            Button cancel = new Button(); cancel.Text = "Cancelar"; cancel.SetBounds(358, 256 + dy, 100, 30); cancel.DialogResult = DialogResult.Cancel;
            ok.Click += delegate
            {
                if (rAll.Checked && cl.CheckedItems.Count == 0) { MessageBox.Show("Marca al menos un modelo.", f.Text); return; }
                f.DialogResult = DialogResult.OK;
            };
            f.ClientSize = new System.Drawing.Size(470, 300 + dy);
            f.AcceptButton = ok; f.CancelButton = cancel;
            f.Controls.AddRange(new Control[] { g1, g2, ok, cancel });
            bool res = f.ShowDialog() == DialogResult.OK;
            onlySel = rSel.Checked;
            cell = q0.Checked ? 0 : q1.Checked ? 0.01 : q2.Checked ? 0.03 : 0.10;
            roots = null; separate = false;
            if (!onlySel)
            {
                List<ModelItem> chosen = CheckedRoots(doc, cl);
                if (chosen.Count < nModels) roots = chosen;
                separate = chosen.Count >= 2 && rSep.Checked;
                if (separate) roots = chosen;
            }
            return res;
        }

        /// <summary>
        /// Simplificación por agrupación de vértices: junta los vértices que caen en la misma celda (y con normal
        /// parecida) y elimina los triángulos que quedan degenerados o repetidos. Las caras planas grandes no cambian.
        /// </summary>
        private static void Simplify(Prim p, double cell)
        {
            int vc = p.Pos.Count / 3;
            if (cell <= 0 || vc < 24) return;
            Dictionary<VKey, int> map = new Dictionary<VKey, int>();
            int[] remap = new int[vc];
            List<float> pos = new List<float>(), nrm = new List<float>();
            for (int i = 0; i < vc; i++)
            {
                VKey k;
                k.X = (int)Math.Floor(p.Pos[i * 3] / cell); k.Y = (int)Math.Floor(p.Pos[i * 3 + 1] / cell); k.Z = (int)Math.Floor(p.Pos[i * 3 + 2] / cell);
                k.NX = (int)Math.Round(p.Nrm[i * 3] * 1.5); k.NY = (int)Math.Round(p.Nrm[i * 3 + 1] * 1.5); k.NZ = (int)Math.Round(p.Nrm[i * 3 + 2] * 1.5);
                int j;
                if (!map.TryGetValue(k, out j))
                {
                    j = pos.Count / 3; map[k] = j;
                    pos.Add(p.Pos[i * 3]); pos.Add(p.Pos[i * 3 + 1]); pos.Add(p.Pos[i * 3 + 2]);
                    nrm.Add(p.Nrm[i * 3]); nrm.Add(p.Nrm[i * 3 + 1]); nrm.Add(p.Nrm[i * 3 + 2]);
                }
                remap[i] = j;
            }
            if (pos.Count / 3 == vc) return; // nada que simplificar
            // posición del vértice de cada celda = la del primero (las esquinas exactas se conservan)
            List<int> idx = new List<int>(p.Idx.Count);
            HashSet<long> seen = new HashSet<long>();
            for (int t = 0; t + 2 < p.Idx.Count; t += 3)
            {
                int a = remap[p.Idx[t]], b = remap[p.Idx[t + 1]], c = remap[p.Idx[t + 2]];
                if (a == b || b == c || a == c) continue;
                int lo = Math.Min(a, Math.Min(b, c)), hi = Math.Max(a, Math.Max(b, c)), mid = a + b + c - lo - hi;
                if (hi < (1 << 21) && !seen.Add((long)lo | ((long)mid << 21) | ((long)hi << 42))) continue; // triángulo repetido
                idx.Add(a); idx.Add(b); idx.Add(c);
            }
            p.Pos = pos; p.Nrm = nrm; p.Idx = idx;
        }

        private static string Trace;
        private static string Export(Document doc, string outPath, bool onlySel, List<ModelItem> roots, Progress prog)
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
                        if (own == null) { string id = ElementIdOf(a2); if (id != null) own = MakeElem(a2, id, x); } // primer antecesor = el más cercano
                        if (a2.Parent == null) x.Source = a2.DisplayName;
                    }
                    if (!hid) Walk(r, own, x);
                    if (x.Cancel) return null;
                }
            }
            else
                foreach (ModelItem r in (roots != null ? (IEnumerable<ModelItem>)roots : doc.Models.RootItems))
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

            // libera los índices de vértices compartidos y quita elementos vacíos (p. ej. el nivel)
            List<Elem> full = new List<Elem>();
            foreach (Elem e in order)
            {
                bool any = false;
                foreach (Prim p in e.Prims.Values) { p.Map = null; if (p.Idx.Count > 0) any = true; }
                if (any) full.Add(e);
            }
            order = full;
            if (order.Count == 0) throw new Exception("No se generó geometría.");

            // simplificación (según la calidad elegida)
            long beforeSimp = 0, afterSimp = 0;
            if (Cell > 0)
                foreach (Elem e in order)
                    foreach (Prim p in e.Prims.Values) { beforeSimp += p.Idx.Count / 3; Simplify(p, Cell); afterSimp += p.Idx.Count / 3; }

            // elementos gigantes (p. ej. un armado completo como un solo objeto): se exportan como su caja
            // para que el GLB sea manejable en el navegador; se listan en el resumen
            StringBuilder boxed = new StringBuilder();
            foreach (Elem e in order)
            {
                long t = 0; int bigMat = 0; long bigT = -1;
                foreach (Prim p in e.Prims.Values) { long pt = p.Idx.Count / 3; t += pt; if (pt > bigT) { bigT = pt; bigMat = p.Material; } }
                if (t <= MaxTriPerElement && !e.Over) continue;
                float[] mn = { float.MaxValue, float.MaxValue, float.MaxValue }, mx = { float.MinValue, float.MinValue, float.MinValue };
                foreach (Prim p in e.Prims.Values)
                    for (int i = 0; i < p.Pos.Count; i++) { int k = i % 3; if (p.Pos[i] < mn[k]) mn[k] = p.Pos[i]; if (p.Pos[i] > mx[k]) mx[k] = p.Pos[i]; }
                Prim b = BoxPrim(mn, mx, bigMat);
                e.Prims = new Dictionary<int, Prim>();
                e.Prims[bigMat] = b;
                e.Simplified = t;
                boxed.Append("\n  · ").Append(e.Name).Append(e.ElementId != null ? " [" + e.ElementId + "]" : "").Append(": ").Append(e.Over ? "más de " + MaxTriPerElement.ToString("N0") : t.ToString("N0")).Append(" triángulos → caja");
            }

            // ¿está el optimizador de BIM Loading (glTF-Transform + Draco, el mismo de los GLB de Revit)?
            string optDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BIMLoading", "optimizador");
            string node = FindNode();
            bool compress = node != null && File.Exists(Path.Combine(optDir, "optimizar.mjs")) && Directory.Exists(Path.Combine(optDir, "node_modules"));
            Quant = !compress;
            OptTris = 0;
            // partes: sin optimizador, ~42 MB (límite de 50 MB por modelo en la plataforma); con optimizador, un solo
            // archivo salvo modelos enormes (el GLB comprimido queda muy por debajo)
            long MaxPart = compress ? 500L * 1048576 : 42L * 1048576;
            List<List<Elem>> parts = new List<List<Elem>>();
            List<Elem> cur = new List<Elem>();
            long curBytes = 0;
            foreach (Elem e in order)
            {
                long b = EstimateBytes(e);
                if (cur.Count > 0 && curBytes + b > MaxPart) { parts.Add(cur); cur = new List<Elem>(); curBytes = 0; }
                cur.Add(e); curBytes += b;
            }
            if (cur.Count > 0) parts.Add(cur);

            int withId = 0;
            Dictionary<string, long> byCat = new Dictionary<string, long>();
            foreach (Elem e in order)
            {
                if (e.ElementId != null) withId++;
                long t = 0;
                foreach (Prim p in e.Prims.Values) t += p.Idx.Count / 3;
                if (e.Simplified > 0) t = e.Simplified;
                string c = e.Category ?? "(sin categoría)";
                long v; byCat.TryGetValue(c, out v); byCat[c] = v + t;
            }
            List<KeyValuePair<string, long>> cats = new List<KeyValuePair<string, long>>(byCat);
            cats.Sort(delegate (KeyValuePair<string, long> a, KeyValuePair<string, long> b) { return b.Value.CompareTo(a.Value); });
            List<KeyValuePair<Elem, long>> heavy = new List<KeyValuePair<Elem, long>>();
            long exported = 0;
            foreach (Elem e in order) { long t = 0; foreach (Prim p in e.Prims.Values) t += p.Idx.Count / 3; exported += t; if (e.Simplified > 0) t = e.Simplified; heavy.Add(new KeyValuePair<Elem, long>(e, t)); }
            heavy.Sort(delegate (KeyValuePair<Elem, long> a, KeyValuePair<Elem, long> b) { return b.Value.CompareTo(a.Value); });
            StringBuilder topEl = new StringBuilder();
            for (int i = 0; i < heavy.Count && i < 5; i++)
                topEl.Append("\n  · ").Append(heavy[i].Key.Name).Append(heavy[i].Key.ElementId != null ? " [" + heavy[i].Key.ElementId + "]" : "").Append(" — ").Append(heavy[i].Key.Category).Append(": ").Append(heavy[i].Value.ToString("N0"));
            StringBuilder top = new StringBuilder();
            for (int i = 0; i < cats.Count && i < 6; i++)
                top.Append("\n  · ").Append(cats[i].Key).Append(": ").Append(cats[i].Value.ToString("N0")).Append(" (").Append((100.0 * cats[i].Value / Math.Max(1, col.Triangles)).ToString("0")).Append("%)");

            StringBuilder files = new StringBuilder();
            long total = 0;
            for (int pi = 0; pi < parts.Count; pi++)
            {
                prog.Update(0.92 + 0.08 * pi / parts.Count);
                string path = parts.Count == 1 ? outPath : Path.Combine(Path.GetDirectoryName(outPath), Path.GetFileNameWithoutExtension(outPath) + "_parte" + (pi + 1) + ".glb");
                string label = parts.Count > 1 ? " (parte " + (pi + 1) + " de " + parts.Count + ")" : "";
                long bytes;
                if (compress)
                {
                    string raw = Path.Combine(Path.GetTempPath(), "blg_navis_" + Guid.NewGuid().ToString("N") + ".glb");
                    WriteGlb(raw, doc, parts[pi], mats, ox, oy, oz, label);
                    string err = Optimize(node, optDir, raw, path, prog);
                    try { File.Delete(raw); } catch { }
                    if (err == "cancel") return null;
                    if (err != null) throw new Exception("No se pudo comprimir el GLB (optimizador BIM Loading):\n" + err);
                    bytes = new FileInfo(path).Length;
                }
                else bytes = WriteGlb(path, doc, parts[pi], mats, ox, oy, oz, label);
                total += bytes;
                files.Append("\n  · ").Append(Path.GetFileName(path)).Append("  —  ").Append((bytes / 1048576.0).ToString("0.0", CultureInfo.InvariantCulture)).Append(" MB");
            }

            string s = (parts.Count == 1 ? "GLB exportado" : "GLB exportado en " + parts.Count + " partes") + (compress ? " (comprimido con Draco, igual que los GLB de Revit):" : " (sin el optimizador de BIM Loading: geometría de 16 bits, máx. 50 MB por parte):") + files +
                "\n\nElementos: " + order.Count.ToString("N0") + " (" + withId.ToString("N0") + " con Element ID)\nTriángulos: " + col.Triangles.ToString("N0") + (exported < col.Triangles ? " (exportados: " + (compress && OptTris > 0 ? OptTris : exported).ToString("N0") + ")" : "") +
                "\n\nCategorías más pesadas (triángulos):" + top + "\n\nElementos más pesados:" + topEl;
            if (Cell > 0 && beforeSimp > 0)
                s += "\n\nSimplificación (detalles < " + (Cell * 100).ToString("0", CultureInfo.InvariantCulture) + " cm): " + beforeSimp.ToString("N0") + " → " + afterSimp.ToString("N0") + " triángulos";
            if (boxed.Length > 0)
                s += "\n\nElementos demasiado pesados exportados solo como su caja (ocúltalos en Navisworks si no los necesitas):" + boxed;
            if ((compress && OptTris > 0 ? OptTris : exported) > 3000000)
                s += "\n\nSugerencia: el modelo es muy pesado para el navegador. Oculta en Navisworks lo que no participa en la coordinación (p. ej. armado/varillas o detalles) y vuelve a exportar: lo oculto no se exporta.";
            return s;
        }

        private static string FindNode()
        {
            string[] cands = {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "nodejs", "node.exe") };
            foreach (string c in cands) if (File.Exists(c)) return c;
            string path = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string d in path.Split(';'))
                try { string c = Path.Combine(d.Trim().Trim('"'), "node.exe"); if (d.Trim().Length > 0 && File.Exists(c)) return c; } catch { }
            return null;
        }

        /// <summary>Ejecuta el optimizador de BIM Loading (simplifica y comprime con Draco). null = bien; "cancel"; o el error.</summary>
        private static string Optimize(string node, string optDir, string raw, string final, Progress prog)
        {
            string res = Path.Combine(Path.GetTempPath(), "blg_navis_" + Guid.NewGuid().ToString("N") + ".json");
            System.Diagnostics.ProcessStartInfo si = new System.Diagnostics.ProcessStartInfo(node,
                "\"" + Path.Combine(optDir, "optimizar.mjs") + "\" \"" + raw + "\" - --draco-salida \"" + final + "\" --resultado \"" + res + "\" --modo bim");
            si.WorkingDirectory = optDir;
            si.UseShellExecute = false; si.CreateNoWindow = true;
            si.RedirectStandardOutput = true; si.RedirectStandardError = true;
            StringBuilder log = new StringBuilder();
            using (System.Diagnostics.Process pr = new System.Diagnostics.Process())
            {
                pr.StartInfo = si;
                pr.OutputDataReceived += delegate (object o, System.Diagnostics.DataReceivedEventArgs a) { if (a.Data != null) lock (log) log.AppendLine(a.Data); };
                pr.ErrorDataReceived += delegate (object o, System.Diagnostics.DataReceivedEventArgs a) { if (a.Data != null) lock (log) log.AppendLine(a.Data); };
                pr.Start(); pr.BeginOutputReadLine(); pr.BeginErrorReadLine();
                double f = 0.93;
                while (!pr.WaitForExit(500))
                {
                    f = Math.Min(0.995, f + 0.0015);
                    if (!prog.Update(f)) { try { pr.Kill(); } catch { } return "cancel"; }
                }
                pr.WaitForExit();
            }
            string json = File.Exists(res) ? File.ReadAllText(res) : "";
            System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(json, "\"triangulosDespues\":\\s*(\\d+)");
            if (m.Success) OptTris += long.Parse(m.Groups[1].Value);
            try { File.Delete(res); } catch { }
            if (Trace != null) File.AppendAllText(Trace, "optimizador:\r\n" + log + json + "\r\n");
            if (!File.Exists(final) || json.IndexOf("\"ok\": true", StringComparison.Ordinal) < 0)
            {
                string t = log.ToString();
                return t.Length > 600 ? t.Substring(t.Length - 600) : (t.Length > 0 ? t : "sin detalles");
            }
            return null;
        }

        private static long EstimateBytes(Elem e)
        {
            long b = 400;
            foreach (Prim p in e.Prims.Values)
            {
                int vc = p.Pos.Count / 3;
                b += vc * 12L + p.Idx.Count * (vc < 65536 ? 2L : 4L) + 200;
            }
            return b;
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

        /// <summary>
        /// GLB con geometría cuantizada (KHR_mesh_quantization): posiciones en enteros de 16 bits por elemento
        /// (traslación y escala en el nodo) y normales en 8 bits → ~12 bytes por vértice.
        /// </summary>
        private static long WriteGlb(string outPath, Document doc, List<Elem> elems, List<Mat> mats, double ox, double oy, double oz, string partLabel)
        {
            MemoryStream bin = new MemoryStream();
            BinaryWriter bw = new BinaryWriter(bin);
            StringBuilder views = new StringBuilder(), accs = new StringBuilder(), meshes = new StringBuilder(), nodes = new StringBuilder();
            int nViews = 0, nAcc = 0, nMesh = 0;
            List<int> children = new List<int>();
            bool[] usedMat = new bool[mats.Count];

            Func<int, int, int, int> view = delegate (int len, int target, int stride)
            {
                int off = (int)bin.Position - len;
                if (views.Length > 0) views.Append(',');
                views.Append("{\"buffer\":0,\"byteOffset\":").Append(off).Append(",\"byteLength\":").Append(len);
                if (stride > 0) views.Append(",\"byteStride\":").Append(stride);
                views.Append(",\"target\":").Append(target).Append('}');
                while (bin.Position % 4 != 0) bw.Write((byte)0);
                return nViews++;
            };

            int nodeIndex = 1; // 0 = raíz
            foreach (Elem e in elems)
            {
                // caja del elemento (todas sus primitivas comparten la cuantización del nodo)
                double[] mn = { double.MaxValue, double.MaxValue, double.MaxValue }, mx = { double.MinValue, double.MinValue, double.MinValue };
                foreach (Prim p in e.Prims.Values)
                    for (int i = 0; i < p.Pos.Count; i++)
                    {
                        double v = p.Pos[i];
                        if (v < mn[i % 3]) mn[i % 3] = v;
                        if (v > mx[i % 3]) mx[i % 3] = v;
                    }
                double[] sc = new double[3];
                for (int k = 0; k < 3; k++) sc[k] = Math.Max((mx[k] - mn[k]) / 65535.0, 1e-7);

                StringBuilder prims = new StringBuilder();
                foreach (Prim p in e.Prims.Values)
                {
                    if (p.Idx.Count == 0) continue;
                    int vc = p.Pos.Count / 3;
                    int vPos, vNrm;
                    float[] pmn = { float.MaxValue, float.MaxValue, float.MaxValue }, pmx = { float.MinValue, float.MinValue, float.MinValue };
                    if (Quant)
                    {
                        // posiciones: UNSIGNED_SHORT normalizado, stride 8
                        for (int i = 0; i < vc; i++)
                        {
                            for (int k = 0; k < 3; k++)
                            {
                                double q = Math.Round((p.Pos[i * 3 + k] - mn[k]) / sc[k]);
                                bw.Write((ushort)Math.Max(0, Math.Min(65535, q)));
                            }
                            bw.Write((ushort)0);
                        }
                        vPos = view(vc * 8, 34962, 8);
                        // normales: BYTE normalizado, stride 4 (corregidas por la escala no uniforme del nodo)
                        for (int i = 0; i < vc; i++)
                        {
                            double nx = p.Nrm[i * 3] * sc[0], ny = p.Nrm[i * 3 + 1] * sc[1], nz = p.Nrm[i * 3 + 2] * sc[2];
                            double l = Math.Sqrt(nx * nx + ny * ny + nz * nz);
                            if (l < 1e-12) { nx = 0; ny = 1; nz = 0; l = 1; }
                            bw.Write((sbyte)Math.Round(nx / l * 127)); bw.Write((sbyte)Math.Round(ny / l * 127)); bw.Write((sbyte)Math.Round(nz / l * 127)); bw.Write((sbyte)0);
                        }
                        vNrm = view(vc * 4, 34962, 4);

                    }
                    else
                    {
                        // sin cuantizar (para el optimizador Draco): FLOAT
                        for (int i = 0; i < p.Pos.Count; i++) { float v = p.Pos[i]; bw.Write(v); int k = i % 3; if (v < pmn[k]) pmn[k] = v; if (v > pmx[k]) pmx[k] = v; }
                        vPos = view(p.Pos.Count * 4, 34962, 0);
                        foreach (float v in p.Nrm) bw.Write(v);
                        vNrm = view(p.Nrm.Count * 4, 34962, 0);
                    }
                    bool small = vc < 65536;
                    foreach (int i in p.Idx) { if (small) bw.Write((ushort)i); else bw.Write((uint)i); }
                    int vIdx = view(p.Idx.Count * (small ? 2 : 4), 34963, 0);

                    if (accs.Length > 0) accs.Append(',');
                    if (Quant)
                        accs.Append("{\"bufferView\":").Append(vPos).Append(",\"componentType\":5123,\"normalized\":true,\"count\":").Append(vc).Append(",\"type\":\"VEC3\",\"min\":[0,0,0],\"max\":[1,1,1]}");
                    else
                        accs.Append("{\"bufferView\":").Append(vPos).Append(",\"componentType\":5126,\"count\":").Append(vc).Append(",\"type\":\"VEC3\",\"min\":[")
                            .Append(F(pmn[0])).Append(',').Append(F(pmn[1])).Append(',').Append(F(pmn[2])).Append("],\"max\":[").Append(F(pmx[0])).Append(',').Append(F(pmx[1])).Append(',').Append(F(pmx[2])).Append("]}");
                    int aPos = nAcc++;
                    accs.Append(",{\"bufferView\":").Append(vNrm).Append(Quant ? ",\"componentType\":5120,\"normalized\":true,\"count\":" : ",\"componentType\":5126,\"count\":").Append(vc).Append(",\"type\":\"VEC3\"}");
                    int aNrm = nAcc++;
                    accs.Append(",{\"bufferView\":").Append(vIdx).Append(",\"componentType\":").Append(small ? 5123 : 5125).Append(",\"count\":").Append(p.Idx.Count).Append(",\"type\":\"SCALAR\"}");
                    int aIdx = nAcc++;
                    if (prims.Length > 0) prims.Append(',');
                    prims.Append("{\"attributes\":{\"POSITION\":").Append(aPos).Append(",\"NORMAL\":").Append(aNrm).Append("},\"indices\":").Append(aIdx).Append(",\"material\":").Append(p.Material).Append('}');
                    usedMat[p.Material] = true;
                }
                if (prims.Length == 0) continue;
                string nodeName = e.ElementId != null ? e.Name + " [" + e.ElementId + "]" : e.Name;
                if (meshes.Length > 0) meshes.Append(',');
                meshes.Append("{\"name\":").Append(J(nodeName)).Append(",\"primitives\":[").Append(prims).Append("]}");
                nodes.Append(",{\"name\":").Append(J(nodeName)).Append(",\"mesh\":").Append(nMesh++);
                if (Quant)
                    nodes.Append(",\"translation\":[").Append(F(mn[0])).Append(',').Append(F(mn[1])).Append(',').Append(F(mn[2]))
                        .Append("],\"scale\":[").Append(F(sc[0] * 65535)).Append(',').Append(F(sc[1] * 65535)).Append(',').Append(F(sc[2] * 65535)).Append(']');
                nodes.Append(",\"extras\":{");
                nodes.Append("\"elementid\":").Append(J(e.ElementId ?? ""));
                if (e.Guid != null) nodes.Append(",\"guid\":").Append(J(e.Guid));
                if (e.Category != null) nodes.Append(",\"category\":").Append(J(e.Category));
                if (e.Level != null) nodes.Append(",\"level\":").Append(J(e.Level));
                if (e.Source != null) nodes.Append(",\"archivo\":").Append(J(e.Source));
                nodes.Append("}}");
                children.Add(nodeIndex++);
                // libera memoria de esta parte
                foreach (Prim p in e.Prims.Values) { p.Pos = null; p.Nrm = null; p.Idx = new List<int>(); }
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

            string rootName = (string.IsNullOrEmpty(doc.FileName) ? "Modelo" : Path.GetFileName(doc.FileName)) + partLabel;
            StringBuilder js = new StringBuilder();
            js.Append("{\"asset\":{\"version\":\"2.0\",\"generator\":\"BIM Loading · Exportar GLB (Navisworks)\"},");
            if (Quant) js.Append("\"extensionsUsed\":[\"KHR_mesh_quantization\"],\"extensionsRequired\":[\"KHR_mesh_quantization\"],");
            js.Append("\"scene\":0,");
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
