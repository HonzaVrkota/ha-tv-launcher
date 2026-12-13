package org.hometv.launcher;

public final class NativeChristmasPolicyTest {
    private static int checks;
    private static void check(boolean ok, String message) { checks++; if (!ok) throw new AssertionError(message); }
    public static void main(String[] args) {
        check(NativeChristmasPolicy.active("auto", 12, 1), "Season starts 1 Dec");
        check(NativeChristmasPolicy.active("auto", 1, 6), "Season ends 6 Jan");
        check(!NativeChristmasPolicy.active("auto", 1, 7), "Off after Epiphany");
        check(!NativeChristmasPolicy.active("auto", 11, 30), "Off in November");
        check(NativeChristmasPolicy.active("on", 7, 1), "Forced on");
        check(!NativeChristmasPolicy.active("off", 12, 24), "Forced off");
        check(NativeChristmasPolicy.active(null, 12, 5), "Unknown mode is auto");
        check(NativeChristmasPolicy.note(12, 13).equals("Do Štědrého dne zbývá 11 dní"), "Plural 5+");
        check(NativeChristmasPolicy.note(12, 21).equals("Do Štědrého dne zbývají 3 dny"), "Plural 2-4");
        check(NativeChristmasPolicy.note(12, 23).equals("Do Štědrého dne zbývá 1 den"), "Singular");
        check(NativeChristmasPolicy.note(12, 24).equals("Štědrý den"), "Christmas Eve");
        check(NativeChristmasPolicy.note(12, 28).isEmpty(), "Quiet between holidays");
        check(NativeChristmasPolicy.note(1, 1).equals("Šťastný nový rok"), "New Year");
        check(NativeChristmasPolicy.greeting(12, 25, "Dobrý den").equals("Veselé Vánoce"), "Christmas greeting");
        check(NativeChristmasPolicy.greeting(12, 27, "Dobrý den").equals("Dobrý den"), "Normal greeting");
        System.out.println("NativeChristmasPolicyTest: " + checks + " checks passed");
    }
}
