module library.catalogue {
    requires java.sql;
    requires library.commons;
    exports library.catalogue to library.lending, library.main;
}
