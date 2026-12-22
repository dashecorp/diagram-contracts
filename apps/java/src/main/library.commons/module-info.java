module library.commons {
    requires java.sql;
    exports library.commons to library.catalogue, library.lending, library.main;
}
