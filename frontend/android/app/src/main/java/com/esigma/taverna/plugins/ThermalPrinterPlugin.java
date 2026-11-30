package com.esigma.taverna.plugins;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.Charset;
import java.util.HashMap;

@CapacitorPlugin(name = "ThermalPrinter")
public class ThermalPrinterPlugin extends Plugin {

    private static final String ACTION_USB_PERMISSION = "com.esigma.taverna.USB_PERMISSION";

    private UsbDevice findPrinterDevice(UsbManager usbManager) {
        HashMap<String, UsbDevice> devices = usbManager.getDeviceList();
        for (UsbDevice device : devices.values()) {
            for (int i = 0; i < device.getInterfaceCount(); i++) {
                UsbInterface intf = device.getInterface(i);
                if (intf.getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER) {
                    return device;
                }
            }
        }
        return devices.values().isEmpty() ? null : devices.values().iterator().next();
    }

    private byte[] buildEscPosReceipt(JSObject payload, String codepage) throws JSONException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Charset charset;
        try {
            charset = Charset.forName("IBM850");
        } catch (Exception e) {
            charset = Charset.forName("ISO-8859-1");
        }

        // ESC @ (Reset)
        out.write(0x1B); out.write(0x40);
        // Code Page CP850 (2) ou CP860 (3)
        out.write(0x1B); out.write(0x74);
        out.write("CP860".equalsIgnoreCase(codepage) ? 0x03 : 0x02);

        // Centralizado + Negrito Cabeçalho
        out.write(0x1B); out.write(0x61); out.write(0x01);
        out.write(0x1B); out.write(0x45); out.write(0x01);
        String loja = payload.optString("lojaNome", "E-SIGMA TAVERNA");
        out.write((loja + "\n").getBytes(charset), 0, (loja + "\n").getBytes(charset).length);
        out.write(0x1B); out.write(0x45); out.write(0x00);

        String sep = "------------------------------------------------\n";
        out.write(sep.getBytes(charset), 0, sep.getBytes(charset).length);

        // Esquerda
        out.write(0x1B); out.write(0x61); out.write(0x00);
        String cmd = "Comanda #" + payload.optInt("comandaId", 0) + "  " + payload.optString("dataHora", "") + "\n";
        String cli = "Cliente: " + payload.optString("clienteNome", "Consumidor") + "\n";
        out.write(cmd.getBytes(charset), 0, cmd.getBytes(charset).length);
        out.write(cli.getBytes(charset), 0, cli.getBytes(charset).length);

        String ret = payload.optString("retiranteNome", "");
        if (!ret.isEmpty()) {
            String rLine = "Retirante: " + ret + "\n";
            out.write(rLine.getBytes(charset), 0, rLine.getBytes(charset).length);
        }
        out.write(sep.getBytes(charset), 0, sep.getBytes(charset).length);

        JSArray itens = payload.optJSONArray("itens");
        if (itens != null) {
            for (int i = 0; i < itens.length(); i++) {
                JSONObject it = itens.getJSONObject(i);
                String nome = it.optString("nome", "Item");
                int qtd = it.optInt("quantidade", 1);
                double sub = it.optDouble("subtotal", 0.0);
                String linha = String.format("%-32s %3dx %9.2f\n",
                        nome.length() > 32 ? nome.substring(0, 32) : nome, qtd, sub);
                byte[] b = linha.getBytes(charset);
                out.write(b, 0, b.length);
            }
        }

        out.write(sep.getBytes(charset), 0, sep.getBytes(charset).length);
        out.write(0x1B); out.write(0x45); out.write(0x01);
        String tot = String.format("TOTAL: R$ %.2f (%s)\n",
                payload.optDouble("total", 0.0),
                payload.optString("formaPagamento", ""));
        byte[] tb = tot.getBytes(charset);
        out.write(tb, 0, tb.length);
        out.write(0x1B); out.write(0x45); out.write(0x00);

        out.write("\n\n\n\n".getBytes(charset), 0, 4);
        // Corte automático obrigatório (GS V 66 0)
        out.write(0x1D); out.write(0x56); out.write(0x42); out.write(0x00);
        return out.toByteArray();
    }

    @PluginMethod
    public void getUsbPrinterStatus(PluginCall call) {
        UsbManager usbManager = (UsbManager) getContext().getSystemService(Context.USB_SERVICE);
        UsbDevice device = usbManager != null ? findPrinterDevice(usbManager) : null;
        JSObject ret = new JSObject();
        ret.put("connected", device != null);
        ret.put("deviceName", device != null ? device.getDeviceName() : null);
        ret.put("hasPermission", device != null && usbManager.hasPermission(device));
        call.resolve(ret);
    }

    @PluginMethod
    public void printReceiptUsb(PluginCall call) {
        JSObject payload = call.getObject("payload");
        if (payload == null) {
            call.reject("Payload obrigatório.");
            return;
        }
        String codepage = call.getString("codepage", "CP850");
        UsbManager usbManager = (UsbManager) getContext().getSystemService(Context.USB_SERVICE);
        if (usbManager == null) {
            call.reject("UsbManager indisponível.");
            return;
        }
        UsbDevice device = findPrinterDevice(usbManager);
        if (device == null) {
            call.reject("Nenhuma impressora USB OTG encontrada.");
            return;
        }
        if (!usbManager.hasPermission(device)) {
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0;
            PendingIntent pi = PendingIntent.getBroadcast(getContext(), 0, new Intent(ACTION_USB_PERMISSION), flags);
            usbManager.requestPermission(device, pi);
            call.reject("Permissão USB solicitada. Tente imprimir novamente.");
            return;
        }

        try {
            byte[] data = buildEscPosReceipt(payload, codepage);
            UsbInterface intf = device.getInterface(0);
            UsbEndpoint outEp = null;
            for (int i = 0; i < intf.getEndpointCount(); i++) {
                UsbEndpoint ep = intf.getEndpoint(i);
                if (ep.getDirection() == UsbConstants.USB_DIR_OUT) {
                    outEp = ep;
                    break;
                }
            }
            if (outEp == null) {
                call.reject("Endpoint OUT USB não encontrado.");
                return;
            }
            UsbDeviceConnection conn = usbManager.openDevice(device);
            if (conn == null || !conn.claimInterface(intf, true)) {
                call.reject("Falha ao abrir interface USB da impressora.");
                return;
            }
            int sent = conn.bulkTransfer(outEp, data, data.length, 4000);
            conn.releaseInterface(intf);
            conn.close();

            JSObject ret = new JSObject();
            ret.put("ok", sent >= 0);
            ret.put("bytesSent", sent);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Erro ao imprimir via USB: " + e.getMessage());
        }
    }

    @PluginMethod
    public void printReceiptTcp(PluginCall call) {
        String host = call.getString("host");
        int port = call.getInt("port", 9100);
        JSObject payload = call.getObject("payload");
        if (host == null || host.isEmpty() || payload == null) {
            call.reject("Host e payload são obrigatórios.");
            return;
        }
        new Thread(() -> {
            try (Socket socket = new Socket()) {
                byte[] data = buildEscPosReceipt(payload, "CP850");
                socket.connect(new InetSocketAddress(host, port), 3500);
                OutputStream os = socket.getOutputStream();
                os.write(data);
                os.flush();
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro ao imprimir via TCP/IP: " + e.getMessage());
            }
        }).start();
    }
}
