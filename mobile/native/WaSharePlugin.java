package in.itparadise.staff;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.ArrayList;

/**
 * Opens WhatsApp (or WhatsApp Business) straight in the chat of the given number with files attached —
 * so a quotation PDF goes to the customer without picking the contact by hand.
 */
@CapacitorPlugin(name = "WaShare")
public class WaSharePlugin extends Plugin {
    private boolean installed(String pkg) {
        try { getContext().getPackageManager().getPackageInfo(pkg, 0); return true; } catch (PackageManager.NameNotFoundException e) { return false; }
    }

    @PluginMethod
    public void available(PluginCall call) {
        JSObject r = new JSObject();
        r.put("whatsapp", installed("com.whatsapp"));
        r.put("business", installed("com.whatsapp.w4b"));
        call.resolve(r);
    }

    @PluginMethod
    public void share(PluginCall call) {
        try {
            String phone = call.getString("phone", "").replaceAll("[^0-9]", "");
            if (phone.length() == 10) phone = "91" + phone;
            String text = call.getString("text", "");
            String want = call.getString("app", "");
            String pkg = !want.isEmpty() && installed(want) ? want : installed("com.whatsapp.w4b") ? "com.whatsapp.w4b" : installed("com.whatsapp") ? "com.whatsapp" : null;
            if (pkg == null) { call.reject("WhatsApp is not installed"); return; }
            JSArray files = call.getArray("files", new JSArray());
            ArrayList<Uri> uris = new ArrayList<>();
            String authority = getContext().getPackageName() + ".fileprovider";
            for (int i = 0; i < files.length(); i++) {
                String f = files.getString(i);
                File file = new File(Uri.parse(f).getPath());
                uris.add(FileProvider.getUriForFile(getContext(), authority, file));
            }
            Intent intent = new Intent(uris.size() > 1 ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND);
            intent.setPackage(pkg);
            intent.setType(uris.size() > 1 ? "*/*" : (files.length() > 0 && files.getString(0).toLowerCase().endsWith(".pdf") ? "application/pdf" : "*/*"));
            if (uris.size() > 1) intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            else if (uris.size() == 1) intent.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            else intent.setType("text/plain");
            if (!text.isEmpty()) intent.putExtra(Intent.EXTRA_TEXT, text);
            if (!phone.isEmpty()) intent.putExtra("jid", phone + "@s.whatsapp.net");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            JSObject r = new JSObject(); r.put("app", pkg); call.resolve(r);
        } catch (Exception e) {
            call.reject("Could not open WhatsApp: " + e.getMessage());
        }
    }
}
