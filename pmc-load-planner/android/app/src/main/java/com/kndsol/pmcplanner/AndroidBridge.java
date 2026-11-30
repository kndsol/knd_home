package com.kndsol.pmcplanner;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * WebView ↔ Android 파일 시스템 브리지
 *  - 저장소 미러: {외부 앱 저장소}/PMC_Data/<폴더>/<파일>.json  (USB 연결 시 Android/data/com.kndsol.pmcplanner/files/PMC_Data)
 *  - 내보내기: 다운로드/PMC_Load_Planner/ (Android 10+ MediaStore)
 */
public class AndroidBridge {
    private static final String TAG = "PMCBridge";
    private static final String MIRROR_DIR = "PMC_Data";
    private static final String EXPORT_DIR = "PMC_Load_Planner";

    private final Context ctx;

    AndroidBridge(Context ctx) { this.ctx = ctx.getApplicationContext(); }

    private File mirrorRoot() {
        File base = ctx.getExternalFilesDir(null);
        if (base == null) base = ctx.getFilesDir();
        return new File(base, MIRROR_DIR);
    }

    @JavascriptInterface
    public String getMirrorPath() { return mirrorRoot().getAbsolutePath(); }

    /** payload: {"dirs":["/적재계획",...], "files":[{"path":"/적재계획/a.json","content":"..."}]} */
    @JavascriptInterface
    public synchronized boolean mirrorSync(String payload) {
        try {
            JSONObject obj = new JSONObject(payload);
            File root = mirrorRoot();
            deleteRecursive(root);
            if (!root.mkdirs() && !root.isDirectory()) return false;
            JSONArray dirs = obj.optJSONArray("dirs");
            if (dirs != null) for (int i = 0; i < dirs.length(); i++) {
                File d = safeChild(root, dirs.getString(i));
                if (d != null) d.mkdirs();
            }
            JSONArray files = obj.optJSONArray("files");
            if (files != null) for (int i = 0; i < files.length(); i++) {
                JSONObject f = files.getJSONObject(i);
                File out = safeChild(root, f.getString("path"));
                if (out == null) continue;
                File parent = out.getParentFile();
                if (parent != null) parent.mkdirs();
                try (FileOutputStream os = new FileOutputStream(out)) {
                    os.write(f.getString("content").getBytes(StandardCharsets.UTF_8));
                }
            }
            return true;
        } catch (Exception e) {
            Log.e(TAG, "mirrorSync", e);
            return false;
        }
    }

    @JavascriptInterface
    public String saveToDownloads(String filename, String mime, String content) {
        return writeDownload(filename, mime, content.getBytes(StandardCharsets.UTF_8));
    }

    @JavascriptInterface
    public String saveBase64ToDownloads(String filename, String mime, String base64) {
        return writeDownload(filename, mime, Base64.decode(base64, Base64.DEFAULT));
    }

    private String writeDownload(String filename, String mime, byte[] bytes) {
        String name = filename.replaceAll("[\\\\/:*?\"<>|]", "_");
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver cr = ctx.getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + EXPORT_DIR);
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) return "";
                try (OutputStream os = cr.openOutputStream(uri)) {
                    if (os == null) return "";
                    os.write(bytes);
                }
                return "다운로드/" + EXPORT_DIR + "/" + name;
            } else {
                File dir = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), EXPORT_DIR);
                dir.mkdirs();
                File out = new File(dir, name);
                try (FileOutputStream os = new FileOutputStream(out)) { os.write(bytes); }
                return out.getAbsolutePath();
            }
        } catch (Exception e) {
            Log.e(TAG, "writeDownload", e);
            return "";
        }
    }

    /** 경로 탈출(../) 방지 */
    private static File safeChild(File root, String rel) throws Exception {
        File f = new File(root, rel.replaceFirst("^/+", ""));
        String rp = root.getCanonicalPath();
        String fp = f.getCanonicalPath();
        return (fp.equals(rp) || fp.startsWith(rp + File.separator)) ? f : null;
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteRecursive(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
