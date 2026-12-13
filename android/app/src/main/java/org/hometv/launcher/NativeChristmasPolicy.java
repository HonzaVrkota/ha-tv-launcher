package org.hometv.launcher;

/** Date rules for the Christmas look. Month is 1-12 of the Prague local date. */
public final class NativeChristmasPolicy {
    private NativeChristmasPolicy() {}

    /** mode: "auto" (1 Dec - 6 Jan), "on" or "off". Unknown values behave as "auto". */
    public static boolean active(String mode, int month, int day) {
        if ("on".equals(mode)) return true;
        if ("off".equals(mode)) return false;
        return month == 12 || (month == 1 && day <= 6);
    }

    /** Countdown or wish for the date line; empty when there is nothing to say. */
    public static String note(int month, int day) {
        if (month == 12 && day < 24) {
            int n = 24 - day;
            return "Do Štědrého dne " + (n == 1 ? "zbývá 1 den" : n <= 4 ? "zbývají " + n + " dny" : "zbývá " + n + " dní");
        }
        if (month == 12 && day == 24) return "Štědrý den";
        if (month == 12 && day <= 26) return "Vánoční svátky";
        if (month == 12 && day == 31) return "Silvestr";
        if (month == 1 && day == 1) return "Šťastný nový rok";
        return "";
    }

    /** Replaces the time-of-day greeting on the Christmas days. */
    public static String greeting(int month, int day, String fallback) {
        return month == 12 && day >= 24 && day <= 26 ? "Veselé Vánoce" : fallback;
    }
}
