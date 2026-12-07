// BIM Loading · conexión directa con la plataforma de coordinación (Supabase).
// Inicio de sesión con la misma cuenta de la plataforma, sesión guardada cifrada (DPAPI, solo este usuario de
// Windows) y llamadas a la función «navisworks» y al almacenamiento. Todo corre con los permisos del usuario.
// (C# 5: se compila en la PC del usuario contra .NET Framework 4.8.)
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

#if BL_LINK
namespace BIMLoading.WebToXml
{
    internal static class Api
    {
        internal const string Url = "https://yxtlggmrfedvuumljppa.supabase.co";
        internal const string AnonKey = "sb_publishable_iACa6vM07N9EWEWnTVgPHA__W_tVUtO"; // clave pública (la seguridad la da RLS)
        internal const string Title = "BIM Loading · Plataforma";

        private static string access, refresh, email;
        private static DateTime expires = DateTime.MinValue;

        private static string SessionFile
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "BIMLoading", "sesion.bin"); }
        }

        internal static JavaScriptSerializer Json()
        {
            JavaScriptSerializer j = new JavaScriptSerializer();
            j.MaxJsonLength = int.MaxValue;
            j.RecursionLimit = 256;
            return j;
        }

        static Api()
        {
            try { ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072; } catch { } // TLS 1.2
        }

        internal static string Email { get { return email; } }
        internal static bool HasSession { get { LoadSession(); return refresh != null; } }

        // ------------------------------------------------------------------ sesión
        private static void LoadSession()
        {
            if (refresh != null) return;
            try
            {
                if (!File.Exists(SessionFile)) return;
                byte[] raw = System.Security.Cryptography.ProtectedData.Unprotect(File.ReadAllBytes(SessionFile), null, System.Security.Cryptography.DataProtectionScope.CurrentUser);
                string[] parts = Encoding.UTF8.GetString(raw).Split('\n');
                if (parts.Length >= 2) { refresh = parts[0]; email = parts[1]; }
            }
            catch { refresh = null; }
        }

        private static void SaveSession()
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(SessionFile));
                byte[] raw = Encoding.UTF8.GetBytes((refresh ?? "") + "\n" + (email ?? ""));
                File.WriteAllBytes(SessionFile, System.Security.Cryptography.ProtectedData.Protect(raw, null, System.Security.Cryptography.DataProtectionScope.CurrentUser));
            }
            catch { }
        }

        internal static void SignOut()
        {
            access = null; refresh = null; email = null; expires = DateTime.MinValue;
            try { if (File.Exists(SessionFile)) File.Delete(SessionFile); } catch { }
        }

        private static void TakeToken(Dictionary<string, object> r)
        {
            access = Str(r, "access_token");
            refresh = Str(r, "refresh_token") ?? refresh;
            double secs = Num(r, "expires_in", 3600);
            expires = DateTime.UtcNow.AddSeconds(secs - 120);
            Dictionary<string, object> u = Obj(r, "user");
            if (u != null && Str(u, "email") != null) email = Str(u, "email");
            SaveSession();
        }

        /// <summary>Inicia sesión con correo y contraseña de la plataforma. Devuelve null si todo bien, o el error.</summary>
        internal static string SignIn(string mail, string password)
        {
            try
            {
                Dictionary<string, object> body = new Dictionary<string, object>();
                body["email"] = mail.Trim().ToLowerInvariant();
                body["password"] = password;
                Dictionary<string, object> r = Send("POST", Url + "/auth/v1/token?grant_type=password", Json().Serialize(body), null, false);
                TakeToken(r);
                return null;
            }
            catch (Exception ex)
            {
                string m = ex.Message;
                if (m.IndexOf("invalid", StringComparison.OrdinalIgnoreCase) >= 0) return "Correo o contraseña incorrectos.";
                if (m.IndexOf("confirm", StringComparison.OrdinalIgnoreCase) >= 0) return "Confirma primero tu correo (revisa la invitación de la plataforma).";
                return m;
            }
        }

        /// <summary>Token válido; pide iniciar sesión si hace falta. null = el usuario canceló.</summary>
        internal static string Token(bool interactive)
        {
            LoadSession();
            if (access != null && DateTime.UtcNow < expires) return access;
            if (refresh != null)
            {
                try
                {
                    Dictionary<string, object> body = new Dictionary<string, object>();
                    body["refresh_token"] = refresh;
                    TakeToken(Send("POST", Url + "/auth/v1/token?grant_type=refresh_token", Json().Serialize(body), null, false));
                    return access;
                }
                catch { access = null; refresh = null; }
            }
            if (!interactive) return null;
            return LoginForm.Ask() ? access : null;
        }

        // ------------------------------------------------------------------ llamadas
        /// <summary>Llama a la función «navisworks» de la plataforma.</summary>
        internal static Dictionary<string, object> Call(string action, Dictionary<string, object> payload)
        {
            string tok = Token(true);
            if (tok == null) throw new OperationCanceledException("Inicio de sesión cancelado.");
            if (payload == null) payload = new Dictionary<string, object>();
            payload["action"] = action;
            string body = Json().Serialize(payload);
            try { return Send("POST", Url + "/functions/v1/navisworks", body, tok, true); }
            catch (UnauthorizedAccessException)
            {
                access = null; expires = DateTime.MinValue;
                tok = Token(true);
                if (tok == null) throw new OperationCanceledException("Inicio de sesión cancelado.");
                return Send("POST", Url + "/functions/v1/navisworks", body, tok, true);
            }
        }

        /// <summary>Igual que Call, pero sin ventanas (para el panel en vivo, en segundo plano). null si no hay sesión.</summary>
        internal static Dictionary<string, object> CallQuiet(string action, Dictionary<string, object> payload)
        {
            string tok = Token(false);
            if (tok == null) return null;
            if (payload == null) payload = new Dictionary<string, object>();
            payload["action"] = action;
            return Send("POST", Url + "/functions/v1/navisworks", Json().Serialize(payload), tok, true);
        }

        /// <summary>Sube un archivo al almacenamiento del proyecto (bucket «models» o «clash-images»).</summary>
        /// <summary>GET a la API REST de la plataforma (con la sesión del usuario; la seguridad la da RLS).</summary>
        internal static object Get(string pathAndQuery)
        {
            string tok = Token(true);
            if (tok == null) throw new OperationCanceledException("Inicio de sesión cancelado.");
            HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(Url + pathAndQuery);
            rq.Method = "GET";
            rq.Timeout = 60 * 1000;
            rq.Headers["apikey"] = AnonKey;
            rq.Headers["Authorization"] = "Bearer " + tok;
            string text = Read(rq, true);
            return string.IsNullOrEmpty(text) ? null : Json().DeserializeObject(text);
        }

        /// <summary>¿Existe el archivo en el almacenamiento de la plataforma?</summary>
        internal static bool Exists(string bucket, string path)
        {
            try
            {
                string tok = Token(false);
                if (tok == null) return false;
                HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(Url + "/storage/v1/object/authenticated/" + bucket + "/" + EscapePath(path));
                rq.Method = "GET";
                rq.AddRange(0, 0); // solo el primer byte
                rq.Timeout = 30 * 1000;
                rq.Headers["apikey"] = AnonKey;
                rq.Headers["Authorization"] = "Bearer " + tok;
                Read(rq, true);
                return true;
            }
            catch { return false; }
        }

        /// <summary>Tests ya publicados en el proyecto: nombre → cantidad de rondas en que aparece.</summary>
        internal static Dictionary<string, int> TestNames(string projectId)
        {
            Dictionary<string, int> res = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            string tok = Token(true);
            if (tok == null) return res;
            HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(Url + "/rest/v1/clash_tests?select=name,round_id&project_id=eq." + Uri.EscapeDataString(projectId) + "&order=sort_order&limit=5000");
            rq.Method = "GET";
            rq.Timeout = 60 * 1000;
            rq.Headers["apikey"] = AnonKey;
            rq.Headers["Authorization"] = "Bearer " + tok;
            object o = Json().DeserializeObject(Read(rq, true));
            object[] arr = o as object[];
            if (arr == null) return res;
            foreach (object it in arr)
            {
                Dictionary<string, object> d = it as Dictionary<string, object>;
                string n = d != null ? (Str(d, "name") ?? "").Trim() : "";
                if (n.Length == 0) continue;
                int c; res.TryGetValue(n, out c); res[n] = c + 1;
            }
            return res;
        }

        internal static void Upload(string bucket, string path, byte[] data, string contentType)
        {
            string tok = Token(true);
            if (tok == null) throw new OperationCanceledException("Inicio de sesión cancelado.");
            HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(Url + "/storage/v1/object/" + bucket + "/" + EscapePath(path));
            rq.Method = "POST";
            rq.Timeout = 30 * 60 * 1000;
            rq.ReadWriteTimeout = 30 * 60 * 1000;
            rq.AllowWriteStreamBuffering = false;
            rq.SendChunked = false;
            rq.ContentType = contentType;
            rq.ContentLength = data.Length;
            rq.Headers["apikey"] = AnonKey;
            rq.Headers["Authorization"] = "Bearer " + tok;
            rq.Headers["x-upsert"] = "true";
            using (Stream s = rq.GetRequestStream()) s.Write(data, 0, data.Length);
            Read(rq, true);
        }

        private static string EscapePath(string p)
        {
            string[] seg = p.Split('/');
            for (int i = 0; i < seg.Length; i++) seg[i] = Uri.EscapeDataString(seg[i]);
            return string.Join("/", seg);
        }

        private static Dictionary<string, object> Send(string method, string url, string json, string token, bool authed)
        {
            HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(url);
            rq.Method = method;
            rq.Timeout = 10 * 60 * 1000;
            rq.ReadWriteTimeout = 10 * 60 * 1000;
            rq.ContentType = "application/json";
            rq.Headers["apikey"] = AnonKey;
            if (token != null) rq.Headers["Authorization"] = "Bearer " + token;
            byte[] b = Encoding.UTF8.GetBytes(json ?? "{}");
            rq.ContentLength = b.Length;
            using (Stream s = rq.GetRequestStream()) s.Write(b, 0, b.Length);
            string text = Read(rq, authed);
            object o = string.IsNullOrEmpty(text) ? null : Json().DeserializeObject(text);
            Dictionary<string, object> d = o as Dictionary<string, object>;
            return d ?? new Dictionary<string, object>();
        }

        private static string Read(HttpWebRequest rq, bool authed)
        {
            try
            {
                using (HttpWebResponse rs = (HttpWebResponse)rq.GetResponse())
                using (StreamReader sr = new StreamReader(rs.GetResponseStream(), Encoding.UTF8))
                    return sr.ReadToEnd();
            }
            catch (WebException ex)
            {
                HttpWebResponse rs = ex.Response as HttpWebResponse;
                if (rs == null) throw new Exception("Sin conexión con la plataforma: " + ex.Message);
                string text;
                using (StreamReader sr = new StreamReader(rs.GetResponseStream(), Encoding.UTF8)) text = sr.ReadToEnd();
                if (authed && rs.StatusCode == HttpStatusCode.Unauthorized) throw new UnauthorizedAccessException("Sesión vencida.");
                string msg = text;
                try
                {
                    Dictionary<string, object> d = Json().DeserializeObject(text) as Dictionary<string, object>;
                    if (d != null) msg = Str(d, "error_description") ?? Str(d, "msg") ?? Str(d, "message") ?? Str(d, "error") ?? text;
                }
                catch { }
                throw new Exception(msg + " (" + (int)rs.StatusCode + ")");
            }
        }

        // ------------------------------------------------------------------ JSON
        internal static string Str(Dictionary<string, object> d, string k)
        {
            object v;
            if (d == null || !d.TryGetValue(k, out v) || v == null) return null;
            return Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture);
        }
        internal static double Num(Dictionary<string, object> d, string k, double def)
        {
            object v;
            if (d == null || !d.TryGetValue(k, out v) || v == null) return def;
            try { return Convert.ToDouble(v, System.Globalization.CultureInfo.InvariantCulture); } catch { return def; }
        }
        internal static Dictionary<string, object> Obj(Dictionary<string, object> d, string k)
        {
            object v;
            if (d == null || !d.TryGetValue(k, out v)) return null;
            return v as Dictionary<string, object>;
        }
        internal static List<Dictionary<string, object>> List(Dictionary<string, object> d, string k)
        {
            List<Dictionary<string, object>> l = new List<Dictionary<string, object>>();
            object v;
            if (d == null || !d.TryGetValue(k, out v) || v == null) return l;
            IEnumerable e = v as IEnumerable;
            if (e == null) return l;
            foreach (object o in e) { Dictionary<string, object> x = o as Dictionary<string, object>; if (x != null) l.Add(x); }
            return l;
        }
    }

    /// <summary>Ventana de inicio de sesión (misma cuenta que la plataforma web).</summary>
    internal static class LoginForm
    {
        internal static bool Ask()
        {
            Form f = new Form();
            f.Text = "BIM Loading · Iniciar sesión en la plataforma";
            f.FormBorderStyle = FormBorderStyle.FixedDialog;
            f.StartPosition = FormStartPosition.CenterScreen;
            f.MinimizeBox = false; f.MaximizeBox = false;
            f.ClientSize = new System.Drawing.Size(420, 250);
            f.Font = new System.Drawing.Font("Segoe UI", 9f);
            Label l = new Label();
            l.SetBounds(16, 12, 388, 40);
            l.Text = "Usa el mismo correo y contraseña con los que entras a coordinacion.bimloading.com.";
            Label le = new Label(); le.Text = "Correo electrónico"; le.SetBounds(16, 58, 388, 18);
            TextBox te = new TextBox(); te.SetBounds(16, 78, 388, 24); te.Text = Api.Email ?? "";
            Label lp = new Label(); lp.Text = "Contraseña"; lp.SetBounds(16, 108, 388, 18);
            TextBox tp = new TextBox(); tp.SetBounds(16, 128, 388, 24); tp.UseSystemPasswordChar = true;
            Label err = new Label(); err.SetBounds(16, 158, 388, 34); err.ForeColor = System.Drawing.Color.Firebrick;
            Button ok = new Button(); ok.Text = "Entrar"; ok.SetBounds(16, 200, 120, 32);
            Button forgot = new Button(); forgot.Text = "Olvidé mi contraseña"; forgot.SetBounds(146, 200, 150, 32);
            Button cancel = new Button(); cancel.Text = "Cancelar"; cancel.SetBounds(304, 200, 100, 32);
            bool result = false;
            ok.Click += delegate
            {
                if (te.Text.Trim().Length == 0 || tp.Text.Length == 0) { err.Text = "Escribe tu correo y tu contraseña."; return; }
                f.Cursor = Cursors.WaitCursor;
                string e = Api.SignIn(te.Text, tp.Text);
                f.Cursor = Cursors.Default;
                if (e != null) { err.Text = e; return; }
                result = true; f.Close();
            };
            forgot.Click += delegate
            {
                try { System.Diagnostics.Process.Start(PlatformLink.Home); } catch { }
                err.Text = "En la plataforma elige «¿Olvidaste tu contraseña?» y vuelve aquí.";
            };
            cancel.Click += delegate { f.Close(); };
            f.AcceptButton = ok; f.CancelButton = cancel;
            f.Controls.AddRange(new Control[] { l, le, te, lp, tp, err, ok, forgot, cancel });
            f.Shown += delegate { if (te.Text.Length > 0) tp.Focus(); };
            f.ShowDialog();
            return result;
        }
    }
}
#endif
