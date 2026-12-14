package br.com.meubusao.bh;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import java.util.Calendar;
import java.util.TimeZone;

public class BusAlarmReceiver extends BroadcastReceiver {

    public static final String CHANNEL_ID = "meubusao_bus_alarms_v1";
    public static final String EXTRA_ALARM_ID = "alarm_id";
    public static final String EXTRA_LINE_CODE = "line_code";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_BODY = "body";
    public static final String EXTRA_REPEAT = "repeat_mode";

    @Override
    public void onReceive(Context context, Intent intent) {
        int alarmId = intent.getIntExtra(EXTRA_ALARM_ID, 1001);
        String lineCode = intent.getStringExtra(EXTRA_LINE_CODE);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);
        String repeat = intent.getStringExtra(EXTRA_REPEAT);

        if (title == null || title.isEmpty()) {
            title = "🚌 Meu Busão — Hora de sair!";
        }
        if (body == null || body.isEmpty()) {
            body = "Seu ônibus favorito está chegando no horário programado.";
        }

        showAlarmNotification(context, alarmId, lineCode, title, body);

        // Reagendamento automático para alarmes recorrentes (diário / dias úteis)
        if ("daily".equals(repeat) || "weekdays".equals(repeat)) {
            scheduleNextOccurrence(context, alarmId, lineCode, title, body, repeat);
        }
    }

    public static void ensureNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) {
                return;
            }
            Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (soundUri == null) {
                soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            }
            AudioAttributes audioAttrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Alarmes de Ônibus (Meu Busão)",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Sinal sonoro e notificação push avisando a hora do seu ônibus favorito.");
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[]{0, 450, 200, 450, 200, 600});
            channel.setSound(soundUri, audioAttrs);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(channel);
        }
    }

    public static void showAlarmNotification(Context context, int alarmId, String lineCode, String title, String body) {
        ensureNotificationChannel(context);

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (lineCode != null && !lineCode.isEmpty()) {
            openIntent.putExtra(EXTRA_LINE_CODE, lineCode);
        }

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentPi = PendingIntent.getActivity(context, alarmId, openIntent, piFlags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(context, CHANNEL_ID)
            : new Notification.Builder(context);

        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (soundUri == null) {
            soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        }

        builder
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(contentPi)
            .setCategory(Notification.CATEGORY_ALARM)
            .setVisibility(Notification.VISIBILITY_PUBLIC);

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            builder.setPriority(Notification.PRIORITY_HIGH);
            builder.setSound(soundUri);
            builder.setVibrate(new long[]{0, 450, 200, 450, 200, 600});
        }

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(alarmId, builder.build());
        }
    }

    public static void scheduleAlarm(
        Context context,
        int alarmId,
        String lineCode,
        long triggerAtMs,
        String title,
        String body,
        String repeatMode
    ) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Intent receiverIntent = new Intent(context, BusAlarmReceiver.class);
        receiverIntent.putExtra(EXTRA_ALARM_ID, alarmId);
        receiverIntent.putExtra(EXTRA_LINE_CODE, lineCode);
        receiverIntent.putExtra(EXTRA_TITLE, title);
        receiverIntent.putExtra(EXTRA_BODY, body);
        receiverIntent.putExtra(EXTRA_REPEAT, repeatMode);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent alarmPi = PendingIntent.getBroadcast(context, alarmId, receiverIntent, piFlags);

        Intent showIntent = new Intent(context, MainActivity.class);
        if (lineCode != null && !lineCode.isEmpty()) {
            showIntent.putExtra(EXTRA_LINE_CODE, lineCode);
        }
        PendingIntent showPi = PendingIntent.getActivity(context, alarmId + 100000, showIntent, piFlags);

        try {
            // setAlarmClock garante disparo exato mesmo em modo Doze sem exigir permissão especial restrita
            AlarmManager.AlarmClockInfo clockInfo = new AlarmManager.AlarmClockInfo(triggerAtMs, showPi);
            am.setAlarmClock(clockInfo, alarmPi);
        } catch (SecurityException e) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, alarmPi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, alarmPi);
            }
        }
    }

    public static void cancelAlarm(Context context, int alarmId) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent receiverIntent = new Intent(context, BusAlarmReceiver.class);
        int piFlags = PendingIntent.FLAG_NO_CREATE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(context, alarmId, receiverIntent, piFlags);
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    private static void scheduleNextOccurrence(
        Context context,
        int alarmId,
        String lineCode,
        String title,
        String body,
        String repeat
    ) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("America/Sao_Paulo"));
        cal.add(Calendar.DAY_OF_YEAR, 1);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);

        if ("weekdays".equals(repeat)) {
            while (cal.get(Calendar.DAY_OF_WEEK) == Calendar.SATURDAY || cal.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY) {
                cal.add(Calendar.DAY_OF_YEAR, 1);
            }
        }
        scheduleAlarm(context, alarmId, lineCode, cal.getTimeInMillis(), title, body, repeat);
    }
}
