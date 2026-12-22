module library.lending {
    requires java.sql;
    requires library.catalogue;
    requires library.commons;
    exports library.lending to library.main;
    exports library.lending.patronprofile to library.main;
}
