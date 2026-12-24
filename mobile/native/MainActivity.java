package com.simpleappslab.pdfstudiopro;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.widget.Toast;
import androidx.core.content.IntentCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;

/**
 * Receives PDFs from "Open with" and "Share" in other apps. Each one is copied into this app's own
 * cache first, then handed to the web view as a file address, so nothing else can be read this way.
 */
public class MainActivity extends BridgeActivity {

    private static final long MAX_BYTES = 60L * 1024 * 1024;

    @Override
    public void onCreate(Bundle state) {
        Intent intent = getIntent();
        // A rebuilt screen or a start from the recent apps list still carries the old file: do not open it again.
        boolean repeated = state != null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        Uri source = takeFile(intent);
        super.onCreate(state);
        if (source != null && !repeated) receive(source);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        Uri source = takeFile(intent);
        super.onNewIntent(intent);
        if (source != null) receive(source);
    }

    /** The file an intent brings, if any. Its address is removed so that nothing else acts on it. */
    private Uri takeFile(Intent intent) {
        String action = intent.getAction();
        Uri source = null;
        if (Intent.ACTION_VIEW.equals(action)) source = intent.getData();
        else if (Intent.ACTION_SEND.equals(action)) source = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
        else return null;
        intent.setAction(Intent.ACTION_MAIN);
        intent.setDataAndType(null, null);
        intent.removeExtra(Intent.EXTRA_STREAM);
        return source != null && ContentResolver.SCHEME_CONTENT.equals(source.getScheme()) ? source : null;
    }

    private void receive(Uri source) {
        new Thread(() -> {
            try {
                Uri copy = Uri.fromFile(copy(source));
                runOnUiThread(() -> MainActivity.super.onNewIntent(new Intent(Intent.ACTION_VIEW, copy)));
            } catch (IOException | RuntimeException error) {
                runOnUiThread(() -> Toast.makeText(this, "This file could not be opened.", Toast.LENGTH_LONG).show());
            }
        }).start();
    }

    private File copy(Uri source) throws IOException {
        // The provider must not be able to point back at this app's own private files.
        if ((getPackageName() + ".fileprovider").equals(source.getAuthority())) throw new IOException("Own file");
        File folder = new File(getCacheDir(), "incoming/" + UUID.randomUUID());
        if (!folder.mkdirs()) throw new IOException("No folder");
        File target = new File(folder, displayName(source));
        try (InputStream input = getContentResolver().openInputStream(source); OutputStream output = new FileOutputStream(target)) {
            if (input == null) throw new IOException("Nothing to read");
            byte[] buffer = new byte[65536];
            long total = 0;
            for (int count; (count = input.read(buffer)) != -1; ) {
                total += count;
                if (total > MAX_BYTES) throw new IOException("Too large");
                output.write(buffer, 0, count);
            }
        } catch (IOException | RuntimeException error) {
            target.delete();
            folder.delete();
            throw error;
        }
        return target;
    }

    /** The name other apps show for the file, reduced to a plain file name. */
    private String displayName(Uri source) {
        String name = null;
        try (Cursor cursor = getContentResolver().query(source, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
        } catch (RuntimeException error) {
            // Some apps do not answer. The default name below is used.
        }
        name = name == null ? "" : name.replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|#%]", "_").replaceAll("^[. ]+", "").trim();
        if (name.length() > 100) name = name.substring(name.length() - 100);
        if (name.isEmpty()) name = "Document";
        return name.toLowerCase().endsWith(".pdf") ? name : name + ".pdf";
    }
}
