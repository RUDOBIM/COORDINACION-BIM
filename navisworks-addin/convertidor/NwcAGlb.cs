// BIM Loading · NWC a GLB — convierte archivos NWC/NWD/NWF a GLB ligeros para la plataforma de coordinación
// sin abrir Navisworks: usa la API de automatización (Navisworks trabaja en segundo plano, sin ventana) y el
// exportador «Exportar GLB» del complemento BIM Loading (mismas coordenadas que el Clash Detective).
// La calidad se ajusta sola para que cada GLB quede por debajo del límite de 50 MB de la plataforma.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

namespace BIMLoading.NwcAGlb
{
    static class Programa
    {
        public static string NavisDir;

        [STAThread]
        static void Main(string[] args)
        {
            NavisDir = BuscarNavisworks();
            // las DLL de automatización se cargan desde la carpeta de Navisworks
            AppDomain.CurrentDomain.AssemblyResolve += delegate (object s, ResolveEventArgs a)
            {
                if (NavisDir == null) return null;
                string f = Path.Combine(NavisDir, new AssemblyName(a.Name).Name + ".dll");
                return File.Exists(f) ? Assembly.LoadFrom(f) : null;
            };
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if (NavisDir == null)
            {
                MessageBox.Show("No se encontró Navisworks Manage 2025, 2026 o 2027 en esta PC.\nEl convertidor necesita Navisworks instalado (no hace falta abrirlo).", "BIM Loading · NWC a GLB", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            // NwcAGlb.exe [archivos o carpetas…] [--auto]  → los agrega a la lista; con --auto convierte y se cierra
            Application.Run(new Ventana(args ?? new string[0]));
        }

        static string BuscarNavisworks()
        {
            string conf = Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "navisworks.txt");
            if (File.Exists(conf)) { string d = File.ReadAllText(conf).Trim(); if (File.Exists(Path.Combine(d, "Autodesk.Navisworks.Automation.dll"))) return d; }
            foreach (string y in new[] { "2027", "2026", "2025" })
            {
                string d = @"C:\Program Files\Autodesk\Navisworks Manage " + y;
                if (File.Exists(Path.Combine(d, "Autodesk.Navisworks.Automation.dll"))) return d;
            }
            return null;
        }
    }

    class Ventana : Form
    {
        const long Limite = 50L * 1048576; // límite por modelo en la plataforma
        // calidades a probar (tamaño de celda en mm): de la más fiel a la más ligera
        static readonly int[] Calidades = { 10, 30, 100, 200 };
        static readonly string[] NombreCalidad = { "Media (1 cm)", "Ligera (3 cm)", "Muy ligera (10 cm)", "Mínima (20 cm)" };

        ListView lista = new ListView();
        TextBox salida = new TextBox();
        CheckBox mismaCarpeta = new CheckBox();
        ComboBox calidad = new ComboBox();
        Button bConvertir = new Button(), bAgregar = new Button(), bCarpeta = new Button(), bQuitar = new Button(), bSalida = new Button(), bAbrir = new Button();
        TextBox log = new TextBox();
        ProgressBar barra = new ProgressBar();
        Label estado = new Label();
        volatile bool cancelar;
        Thread hilo;

        bool auto;
        public Ventana(string[] args) : this()
        {
            foreach (string a in args)
                if (a.Equals("--auto", StringComparison.OrdinalIgnoreCase)) auto = true;
                else if (File.Exists(a) || Directory.Exists(a)) Agregar(a);
            if (auto && lista.Items.Count > 0) Shown += delegate { Iniciar(); };
        }

        public Ventana()
        {
            Text = "BIM Loading · Convertidor NWC a GLB";
            Font = new Font("Segoe UI", 9f);
            ClientSize = new Size(860, 600);
            MinimumSize = new Size(760, 520);
            StartPosition = FormStartPosition.CenterScreen;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            Label t = new Label();
            t.Text = "Convierte modelos de Navisworks (NWC, NWD, NWF) a GLB ligeros para la plataforma de coordinación, sin abrir Navisworks.\n" +
                     "Los GLB salen en las mismas coordenadas que el Clash Detective y por debajo de 50 MB.";
            t.SetBounds(12, 10, 836, 36); t.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;

            lista.SetBounds(12, 52, 700, 220);
            lista.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            lista.View = View.Details; lista.FullRowSelect = true; lista.GridLines = true; lista.AllowDrop = true;
            lista.Columns.Add("Archivo", 330); lista.Columns.Add("Tamaño", 80); lista.Columns.Add("Estado", 140); lista.Columns.Add("GLB", 140);
            lista.DragEnter += delegate (object s, DragEventArgs e) { if (e.Data.GetDataPresent(DataFormats.FileDrop)) e.Effect = DragDropEffects.Copy; };
            lista.DragDrop += delegate (object s, DragEventArgs e) { foreach (string f in (string[])e.Data.GetData(DataFormats.FileDrop)) Agregar(f); };

            bAgregar.Text = "Agregar archivos…"; bAgregar.SetBounds(722, 52, 126, 30);
            bCarpeta.Text = "Agregar carpeta…"; bCarpeta.SetBounds(722, 88, 126, 30);
            bQuitar.Text = "Quitar"; bQuitar.SetBounds(722, 124, 126, 30);
            foreach (Button b in new[] { bAgregar, bCarpeta, bQuitar }) b.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            bAgregar.Click += delegate
            {
                OpenFileDialog d = new OpenFileDialog();
                d.Filter = "Modelos de Navisworks (*.nwc;*.nwd;*.nwf)|*.nwc;*.nwd;*.nwf"; d.Multiselect = true; d.Title = "Elige los modelos a convertir";
                if (d.ShowDialog() == DialogResult.OK) foreach (string f in d.FileNames) Agregar(f);
            };
            bCarpeta.Click += delegate
            {
                FolderBrowserDialog d = new FolderBrowserDialog(); d.Description = "Carpeta con los NWC (se incluyen las subcarpetas)";
                if (d.ShowDialog() == DialogResult.OK)
                    foreach (string f in Directory.GetFiles(d.SelectedPath, "*.nwc", SearchOption.AllDirectories)) Agregar(f);
            };
            bQuitar.Click += delegate { foreach (ListViewItem i in lista.SelectedItems) lista.Items.Remove(i); };

            mismaCarpeta.Text = "Guardar cada GLB junto a su NWC"; mismaCarpeta.Checked = true; mismaCarpeta.SetBounds(12, 282, 260, 22);
            salida.SetBounds(276, 281, 436, 23); salida.Enabled = false; salida.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            bSalida.Text = "Carpeta…"; bSalida.SetBounds(722, 279, 126, 27); bSalida.Enabled = false; bSalida.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            mismaCarpeta.CheckedChanged += delegate { salida.Enabled = bSalida.Enabled = !mismaCarpeta.Checked; };
            bSalida.Click += delegate { FolderBrowserDialog d = new FolderBrowserDialog(); d.Description = "Carpeta donde se guardan los GLB"; if (d.ShowDialog() == DialogResult.OK) salida.Text = d.SelectedPath; };

            Label lc = new Label(); lc.Text = "Calidad:"; lc.SetBounds(12, 314, 60, 22);
            calidad.DropDownStyle = ComboBoxStyle.DropDownList; calidad.SetBounds(76, 311, 420, 23);
            calidad.Items.Add("Automática — la más fiel que quede por debajo de 50 MB (recomendada)");
            for (int i = 0; i < Calidades.Length; i++) calidad.Items.Add(NombreCalidad[i] + " — simplifica detalles menores de " + (Calidades[i] / 10.0).ToString("0", CultureInfo.InvariantCulture) + " cm");
            calidad.SelectedIndex = 0;

            bConvertir.Text = "Convertir"; bConvertir.SetBounds(600, 306, 120, 32); bConvertir.Font = new Font(Font, FontStyle.Bold);
            bAbrir.Text = "Abrir carpeta"; bAbrir.SetBounds(728, 306, 120, 32); bAbrir.Enabled = false;
            foreach (Button b in new[] { bConvertir, bAbrir }) b.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            bConvertir.Click += delegate { if (hilo != null && hilo.IsAlive) { cancelar = true; bConvertir.Enabled = false; Escribir("Cancelando al terminar el archivo actual…"); } else Iniciar(); };
            bAbrir.Click += delegate { string d = CarpetaDe(lista.Items.Count > 0 ? (string)lista.Items[0].Tag : null); if (d != null) System.Diagnostics.Process.Start("explorer.exe", "\"" + d + "\""); };

            barra.SetBounds(12, 346, 836, 14); barra.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            estado.SetBounds(12, 364, 836, 20); estado.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            estado.Text = "Agrega los modelos (también puedes arrastrarlos a la lista).";
            log.Multiline = true; log.ReadOnly = true; log.ScrollBars = ScrollBars.Vertical; log.SetBounds(12, 388, 836, 200);
            log.Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right;
            log.Font = new Font("Consolas", 8.5f); log.BackColor = Color.White;

            Controls.AddRange(new Control[] { t, lista, bAgregar, bCarpeta, bQuitar, mismaCarpeta, salida, bSalida, lc, calidad, bConvertir, bAbrir, barra, estado, log });
            FormClosing += delegate (object s, FormClosingEventArgs e)
            {
                if (hilo != null && hilo.IsAlive && !auto && MessageBox.Show("Hay una conversión en curso. ¿Cancelarla y salir?", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) e.Cancel = true;
                else cancelar = true;
            };
        }

        void Agregar(string f)
        {
            if (Directory.Exists(f)) { foreach (string g in Directory.GetFiles(f, "*.nwc", SearchOption.AllDirectories)) Agregar(g); return; }
            string ext = Path.GetExtension(f).ToLowerInvariant();
            if (ext != ".nwc" && ext != ".nwd" && ext != ".nwf") return;
            foreach (ListViewItem i in lista.Items) if (string.Equals((string)i.Tag, f, StringComparison.OrdinalIgnoreCase)) return;
            ListViewItem it = new ListViewItem(Path.GetFileName(f));
            it.Tag = f;
            it.SubItems.Add(Mb(new FileInfo(f).Length));
            it.SubItems.Add("Pendiente");
            it.SubItems.Add("");
            lista.Items.Add(it);
        }

        string CarpetaDe(string nwc)
        {
            if (!mismaCarpeta.Checked && Directory.Exists(salida.Text)) return salida.Text;
            return nwc != null ? Path.GetDirectoryName(nwc) : null;
        }

        static string Mb(long b) { return (b / 1048576.0).ToString("0.0", CultureInfo.InvariantCulture) + " MB"; }

        void Escribir(string s)
        {
            if (InvokeRequired) { BeginInvoke((Action)(() => Escribir(s))); return; }
            log.AppendText(DateTime.Now.ToString("HH:mm:ss") + "  " + s.Replace("\n", "\r\n          ") + "\r\n");
        }
        void Estado(string s, int pct)
        {
            if (InvokeRequired) { BeginInvoke((Action)(() => Estado(s, pct))); return; }
            estado.Text = s; if (pct >= 0) barra.Value = Math.Max(0, Math.Min(100, pct));
        }
        void Fila(ListViewItem it, string st, string glb)
        {
            if (InvokeRequired) { BeginInvoke((Action)(() => Fila(it, st, glb))); return; }
            it.SubItems[2].Text = st; if (glb != null) it.SubItems[3].Text = glb;
        }

        void Iniciar()
        {
            if (lista.Items.Count == 0) { MessageBox.Show("Agrega al menos un modelo NWC.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
            if (!mismaCarpeta.Checked && !Directory.Exists(salida.Text)) { MessageBox.Show("Elige la carpeta donde se guardarán los GLB.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
            List<ListViewItem> items = new List<ListViewItem>();
            foreach (ListViewItem i in lista.Items) items.Add(i);
            int modo = calidad.SelectedIndex; // 0 = automática
            string dest = mismaCarpeta.Checked ? null : salida.Text;
            cancelar = false;
            bConvertir.Text = "Cancelar"; bAbrir.Enabled = false;
            foreach (Control c in new Control[] { bAgregar, bCarpeta, bQuitar, mismaCarpeta, calidad, bSalida, salida }) c.Enabled = false;
            hilo = new Thread(() => Trabajar(items, modo, dest));
            hilo.SetApartmentState(ApartmentState.STA);
            hilo.IsBackground = true;
            hilo.Start();
        }

        void Terminar()
        {
            if (InvokeRequired) { BeginInvoke((Action)Terminar); return; }
            bConvertir.Text = "Convertir"; bConvertir.Enabled = true; bAbrir.Enabled = true;
            if (auto)
            {
                try { File.WriteAllText(Path.Combine(Path.GetTempPath(), "BIMLoading_NwcAGlb.log"), log.Text); } catch { }
                Close();
                return;
            }
            foreach (Control c in new Control[] { bAgregar, bCarpeta, bQuitar, mismaCarpeta, calidad }) c.Enabled = true;
            salida.Enabled = bSalida.Enabled = !mismaCarpeta.Checked;
        }

        void Trabajar(List<ListViewItem> items, int modo, string dest)
        {
            Autodesk.Navisworks.Api.Automation.NavisworksApplication app = null;
            int ok = 0;
            try
            {
                Estado("Iniciando Navisworks en segundo plano…", 2);
                Escribir("Iniciando Navisworks en segundo plano (" + Path.GetFileName(Programa.NavisDir) + ")…");
                app = new Autodesk.Navisworks.Api.Automation.NavisworksApplication();
                try { app.DisableProgress(); } catch { }
                for (int n = 0; n < items.Count && !cancelar; n++)
                {
                    ListViewItem it = items[n];
                    string nwc = (string)it.Tag;
                    string carpeta = dest ?? Path.GetDirectoryName(nwc);
                    string glb = Path.Combine(carpeta, Path.GetFileNameWithoutExtension(nwc) + ".glb");
                    int pctBase = (int)(100.0 * n / items.Count);
                    Fila(it, "Abriendo…", "");
                    Estado("(" + (n + 1) + "/" + items.Count + ") Abriendo " + Path.GetFileName(nwc) + "…", pctBase);
                    Escribir("── " + Path.GetFileName(nwc) + " (" + Mb(new FileInfo(nwc).Length) + ")");
                    DateTime t0 = DateTime.Now;
                    try
                    {
                        app.OpenFile(nwc);
                    }
                    catch (Exception ex)
                    {
                        Fila(it, "Error al abrir", null); Escribir("No se pudo abrir: " + ex.Message); continue;
                    }
                    int[] intentos = modo == 0 ? Calidades : new[] { Calidades[modo - 1] };
                    string resultado = null;
                    for (int q = 0; q < intentos.Length && !cancelar; q++)
                    {
                        int qi = Array.IndexOf(Calidades, intentos[q]);
                        Fila(it, "Exportando " + NombreCalidad[qi] + "…", "");
                        Estado("(" + (n + 1) + "/" + items.Count + ") " + Path.GetFileName(nwc) + " — exportando, calidad " + NombreCalidad[qi] + "…", pctBase + 100 / items.Count / 3);
                        BorrarSalidas(glb);
                        app.ExecuteAddInPlugin("ExportGlb.BIMLoading", glb, intentos[q].ToString(CultureInfo.InvariantCulture));
                        string rep = File.Exists(glb + ".log") ? File.ReadAllText(glb + ".log") : "";
                        try { File.Delete(glb + ".log"); File.Delete(glb + ".trace"); } catch { }
                        List<string> archivos = Salidas(glb);
                        if (archivos.Count == 0)
                        {
                            Escribir("No se generó el GLB." + (rep.Length > 0 ? "\n" + rep : "\n¿Está instalado el complemento «BIM Loading» (Exportar GLB) para esta versión de Navisworks?"));
                            break;
                        }
                        long max = 0, total = 0;
                        foreach (string a in archivos) { long l = new FileInfo(a).Length; total += l; if (l > max) max = l; }
                        bool cabe = archivos.Count == 1 && max <= Limite;
                        Escribir("Calidad " + NombreCalidad[qi] + ": " + (archivos.Count == 1 ? Mb(total) : archivos.Count + " partes, " + Mb(total)) + (cabe ? "  ✓" : "  (supera 50 MB)"));
                        if (cabe || q == intentos.Length - 1)
                        {
                            string tri = Linea(rep, "Triángulos:");
                            resultado = (archivos.Count == 1 ? Mb(total) : archivos.Count + " partes · " + Mb(total)) + " · " + NombreCalidad[qi].Split(' ')[0];
                            Escribir((cabe ? "Listo: " : "Atención: aun en la calidad más ligera queda en " + archivos.Count + " archivo(s); súbelos por separado o oculta elementos que no participen en la coordinación.\n") +
                                     string.Join(", ", archivos.ConvertAll(Path.GetFileName)) + (tri != null ? "\n" + tri : "") + "\nTiempo: " + (DateTime.Now - t0).TotalSeconds.ToString("0") + " s");
                            if (cabe) ok++;
                            break;
                        }
                    }
                    Fila(it, resultado != null ? (resultado.Contains("partes") ? "Revisar" : "Listo ✓") : cancelar ? "Cancelado" : "Error", resultado ?? "");
                }
            }
            catch (Exception ex)
            {
                Escribir("ERROR: " + ex.Message + (ex.InnerException != null ? "\n" + ex.InnerException.Message : "") +
                         "\nComprueba que Navisworks Manage tenga licencia activa en esta PC.");
            }
            finally
            {
                try { if (app != null) app.Dispose(); } catch { }
            }
            Estado(cancelar ? "Cancelado." : "Terminado: " + ok + " de " + items.Count + " modelo(s) convertidos por debajo de 50 MB.", 100);
            Escribir(cancelar ? "Cancelado." : "Terminado. Sube los GLB a la plataforma en «Rondas» (Carpeta de los modelos).");
            Terminar();
        }

        static string Linea(string rep, string clave)
        {
            foreach (string l in rep.Split('\n')) if (l.StartsWith(clave)) return l.Trim();
            return null;
        }

        static List<string> Salidas(string glb)
        {
            List<string> r = new List<string>();
            if (File.Exists(glb)) r.Add(glb);
            string d = Path.GetDirectoryName(glb), b = Path.GetFileNameWithoutExtension(glb);
            foreach (string p in Directory.GetFiles(d, b + "_parte*.glb")) r.Add(p);
            return r;
        }

        static void BorrarSalidas(string glb)
        {
            foreach (string f in Salidas(glb)) try { File.Delete(f); } catch { }
        }
    }
}
