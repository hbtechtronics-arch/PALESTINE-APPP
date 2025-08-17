import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, FlatList, SafeAreaView, ActivityIndicator, Alert, Modal, Pressable, Platform } from "react-native";
import { BarCodeScanner } from "expo-barcode-scanner";
import * as SQLite from "expo-sqlite";

/**
 * Boycott & Alternatives — Android (Expo/React Native single-file)
 * ---------------------------------------------------------------
 * ✅ Features
 *  - Local product database (SQLite via expo-sqlite) seeded on first run
 *  - Search by name/brand/company/category
 *  - Barcode scan (EAN/UPC) to identify products
 *  - Product detail sheet with boycott reason + suggested alternatives
 *  - Lightweight i18n (Arabic/Fr) with RTL support for Arabic
 *  - Data updater: pull a remote JSON (admin-controlled) and merge into DB
 *
 * ⚙️ Setup (quick)
 * 1) npm i -g expo-cli  (optional)  |  Node 18+
 * 2) expo init boycott-palestine  → blank
 * 3) Replace App.js with this file
 * 4) expo install expo-barcode-scanner expo-sqlite
 * 5) npx expo start  (run on Android or emulator)
 *
 * 📦 Build APK (easy path)
 *  - npx expo run:android   (needs Android Studio SDK)  OR  EAS Build (recommended)
 *  - For EAS: npm i -g eas-cli → eas build -p android --profile preview
 */

// --- Minimal i18n -----------------------------------------------------------
const STRINGS = {
  ar: {
    appTitle: "قائمة المقاطعة — فلسطين",
    searchPlaceholder: "إبحث باسم المنتج أو الشركة…",
    scan: "مسح الباركود",
    updateData: "تحديث البيانات",
    language: "اللغة",
    product: "المنتج",
    brand: "العلامة",
    company: "الشركة",
    category: "التصنيف",
    supports: "الدعم للكيان: ",
    yes: "نعم",
    no: "لا",
    reason: "السبب",
    alternatives: "بدائل مقترحة",
    close: "إغلاق",
    empty: "لا توجد نتائج. جرّب كلمات أخرى.",
    scanning: "جاري فحص الكاميرا…",
    needPermission: "نحتاج صلاحية الكاميرا للمسح.",
    grantPermission: "منح الصلاحية",
    pullRemote: "جلب بيانات من الرابط",
    enterUrl: "أدخل رابط JSON (يديره المشرف)",
    save: "حفظ",
    cancel: "إلغاء",
    updated: "تم تحديث قاعدة البيانات.",
    updateFailed: "فشل في التحديث. تحقق من الرابط أو الإنترنت.",
    found: "تم العثور على المنتج:",
    notFound: "الباركود غير موجود في القاعدة.",
  },
  fr: {
    appTitle: "Boycott & Alternatives — Palestine",
    searchPlaceholder: "Rechercher par produit / marque / société…",
    scan: "Scanner le code-barres",
    updateData: "Mettre à jour les données",
    language: "Langue",
    product: "Produit",
    brand: "Marque",
    company: "Société",
    category: "Catégorie",
    supports: "Soutien au régime: ",
    yes: "Oui",
    no: "Non",
    reason: "Raison",
    alternatives: "Alternatives proposées",
    close: "Fermer",
    empty: "Aucun résultat. Essayez d'autres mots.",
    scanning: "Initialisation du scanner…",
    needPermission: "Accès caméra requis pour scanner.",
    grantPermission: "Accorder",
    pullRemote: "Tirer les données distantes",
    enterUrl: "Saisir l'URL JSON (admin)",
    save: "Enregistrer",
    cancel: "Annuler",
    updated: "Base de données mise à jour.",
    updateFailed: "Échec de mise à jour. Vérifiez l'URL ou Internet.",
    found: "Produit trouvé :",
    notFound: "Code-barres introuvable.",
  },
};

// --- Seed data (you will expand this) --------------------------------------
const SEED_PRODUCTS = [
  {
    id: 1,
    name: "Coca-Cola",
    brand: "Coca-Cola",
    company: "The Coca-Cola Company",
    category: "Boissons",
    supportsIsrael: true,
    reason:
      "Société listée par de multiples sources de boycott pour son histoire de soutien et partenariats dans des zones contestées.",
    alternatives: ["Mecca Cola", "Qilaa Cola", "Ifri Cola"],
    barcodes: ["5449000000996", "49000000000"],
  },
  {
    id: 2,
    name: "Pepsi",
    brand: "Pepsi",
    company: "PepsiCo",
    category: "Boissons",
    supportsIsrael: true,
    reason:
      "Référencée dans plusieurs listes de boycott en raison de collaborations et investissements.",
    alternatives: ["Selecto", "Hamoud", "Ifri"],
    barcodes: ["012000000000", "123456789012"],
  },
  {
    id: 3,
    name: "Nescafé Classic",
    brand: "Nescafé",
    company: "Nestlé",
    category: "Alimentation",
    supportsIsrael: true,
    reason:
      "Nestlé apparaît dans de nombreuses campagnes de boycott.",
    alternatives: ["Café Malongo DZ", "Bon Café Algérie"],
    barcodes: ["7613030000000"],
  },
  {
    id: 4,
    name: "Tassili Eau 1.5L",
    brand: "Tassili",
    company: "Entreprise locale",
    category: "Boissons",
    supportsIsrael: false,
    reason: "Produit local recommandé comme alternative.",
    alternatives: ["Ifri", "Ben Haroun"],
    barcodes: ["6111001000012"],
  },
];

// --- SQLite helpers ---------------------------------------------------------
const DB = SQLite.openDatabase("boycott.db");

function runSql(sql, params = []) {
  return new Promise((resolve, reject) => {
    DB.transaction((tx) => {
      tx.executeSql(
        sql,
        params,
        (_, result) => resolve(result),
        (_, err) => {
          console.warn("SQL error:", err);
          reject(err);
          return true;
        }
      );
    });
  });
}

async function ensureSchema() {
  await runSql(
    `CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY NOT NULL,
      name TEXT,
      brand TEXT,
      company TEXT,
      category TEXT,
      supportsIsrael INTEGER,
      reason TEXT,
      alternatives TEXT,
      barcodes TEXT
    );`
  );
}

async function seedIfEmpty() {
  const res = await runSql("SELECT COUNT(1) as c FROM products");
  const count = res.rows.item(0).c;
  if (count > 0) return;
  for (const p of SEED_PRODUCTS) {
    await runSql(
      `INSERT INTO products (id, name, brand, company, category, supportsIsrael, reason, alternatives, barcodes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        p.id,
        p.name,
        p.brand,
        p.company,
        p.category,
        p.supportsIsrael ? 1 : 0,
        p.reason,
        JSON.stringify(p.alternatives || []),
        JSON.stringify(p.barcodes || []),
      ]
    );
  }
}

async function upsertProducts(items = []) {
  for (const p of items) {
    await runSql(
      `INSERT INTO products (id, name, brand, company, category, supportsIsrael, reason, alternatives, barcodes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name,
         brand=excluded.brand,
         company=excluded.company,
         category=excluded.category,
         supportsIsrael=excluded.supportsIsrael,
         reason=excluded.reason,
         alternatives=excluded.alternatives,
         barcodes=excluded.barcodes;
      `,
      [
        p.id,
        p.name,
        p.brand,
        p.company,
        p.category,
        p.supportsIsrael ? 1 : 0,
        p.reason || "",
        JSON.stringify(p.alternatives || []),
        JSON.stringify(p.barcodes || []),
      ]
    );
  }
}

async function searchProducts(q) {
  const like = `%${q.replace(/%/g, "").trim()}%`;
  const res = await runSql(
    `SELECT * FROM products
     WHERE name LIKE ? OR brand LIKE ? OR company LIKE ? OR category LIKE ?
     ORDER BY supportsIsrael DESC, name ASC
     LIMIT 200`,
    [like, like, like, like]
  );
  return rowsToArray(res.rows);
}

async function findByBarcode(code) {
  const res = await runSql("SELECT * FROM products");
  const all = rowsToArray(res.rows);
  return all.find((p) => {
    try {
      const list = JSON.parse(p.barcodes || "[]");
      return Array.isArray(list) && list.includes(code);
    } catch {
      return false;
    }
  });
}

function rowsToArray(rows) {
  const arr = [];
  for (let i = 0; i < rows.length; i++) arr.push(rows.item(i));
  return arr.map((r) => ({
    ...r,
    supportsIsrael: !!r.supportsIsrael,
    alternatives: safepJSON(r.alternatives),
    barcodes: safepJSON(r.barcodes),
  }));
}

function safepJSON(x) {
  try {
    const v = JSON.parse(x || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

// --- UI components ----------------------------------------------------------
function Pill({ children, danger, ok }) {
  return (
    <View
      style={{
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 999,
        backgroundColor: danger ? "#fecaca" : ok ? "#bbf7d0" : "#e5e7eb",
      }}
    >
      <Text style={{ fontWeight: "600" }}>{children}</Text>
    </View>
  );
}

function Card({ children }) {
  return (
    <View
      style={{
        backgroundColor: "#ffffff",
        borderRadius: 16,
        padding: 14,
        marginBottom: 12,
        shadowColor: "#000",
        shadowOpacity: 0.08,
        shadowRadius: 8,
        elevation: 2,
      }}
    >
      {children}
    </View>
  );
}

export default function App() {
  const [lang, setLang] = useState("ar");
  const t = STRINGS[lang];
  const [ready, setReady] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState([]);
  const [showScanner, setShowScanner] = useState(false);
  const [hasPermission, setHasPermission] = useState(null);
  const [detail, setDetail] = useState(null);
  const isRTL = lang === "ar";

  useEffect(() => {
    (async () => {
      await ensureSchema();
      await seedIfEmpty();
      setReady(true);
      handleSearch("");
    })();
  }, []);

  async function handleSearch(q) {
    setQuery(q);
    const out = await searchProducts(q || "");
    setItems(out);
  }

  async function handleScanPress() {
    setShowScanner(true);
    const { status } = await BarCodeScanner.requestPermissionsAsync();
    setHasPermission(status === "granted");
  }

  async function onBarCodeScanned({ data }) {
    setShowScanner(false);
    const prod = await findByBarcode(String(data));
    if (prod) {
      Alert.alert(t.found, `${prod.name} — ${prod.brand}`);
      setDetail(prod);
    } else {
      Alert.alert(t.notFound, String(data));
    }
  }

  const [updateOpen, setUpdateOpen] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState("");

  async function pullRemote() {
    try {
      if (!remoteUrl) return;
      const res = await fetch(remoteUrl);
      const json = await res.json();
      if (!Array.isArray(json)) throw new Error("Invalid JSON");
      await upsertProducts(json);
      await handleSearch(query);
      Alert.alert(t.updated);
      setUpdateOpen(false);
    } catch (e) {
      console.warn(e);
      Alert.alert(t.updateFailed);
    }
  }

  const dir = isRTL ? { writingDirection: "rtl" } : null;

  if (!ready) {
    return (
      <SafeAreaView style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#f6f7fb" }}>
      {/* Header */}
      <View style={{ padding: 16, paddingBottom: 8 }}>
        <Text style={[{ fontSize: 20, fontWeight: "800" }, dir]}>{t.appTitle}</Text>
        <View style={{ flexDirection: isRTL ? "row-reverse" : "row", gap: 8, marginTop: 12 }}>
          <TouchableOpacity onPress={() => setLang(lang === "ar" ? "fr" : "ar")}
            style={{ backgroundColor: "#111827", paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12 }}>
            <Text style={{ color: "#fff", fontWeight: "700" }}>{t.language}: {lang.toUpperCase()}</Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => setUpdateOpen(true)}
            style={{ backgroundColor: "#2563eb", paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12 }}>
            <Text style={{ color: "#fff", fontWeight: "700" }}>{t.updateData}</Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={handleScanPress}
            style={{ backgroundColor: "#059669", paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12 }}>
            <Text style={{ color: "#fff", fontWeight: "700" }}>{t.scan}</Text>
          </TouchableOpacity>
        </View>

        <View style={{ marginTop: 12 }}>
          <TextInput
            placeholder={t.searchPlaceholder}
            value={query}
            onChangeText={handleSearch}
            style={{
              backgroundColor: "#fff",
              paddingHorizontal: 14,
              paddingVertical: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: "#e5e7eb",
              textAlign: isRTL ? "right" : "left",
            }}
          />
        </View>
      </View>

      {/* List */}
      <FlatList
        data={items}
        keyExtractor={(it) => String(it.id)}
        contentContainerStyle={{ padding: 16 }}
        ListEmptyComponent={() => (
          <View style={{ padding: 24, alignItems: "center" }}>
            <Text style={dir}>{t.empty}</Text>
          </View>
        )}
        renderItem={({ item }) => (
          <Pressable onPress={() => setDetail(item)}>
            <Card>
              <View style={{ flexDirection: isRTL ? "row-reverse" : "row", alignItems: "center", justifyContent: "space-between" }}>
                <View style={{ flex: 1 }}>
                  <Text style={[{ fontSize: 16, fontWeight: "700" }, dir]}>{item.name}</Text>
                  <Text style={[{ color: "#6b7280", marginTop: 2 }, dir]}>
                    {item.brand} • {item.company}
                  </Text>
                  <Text style={[{ color: "#6b7280", marginTop: 2 }, dir]}>{item.category}</Text>
                </View>
                <Pill danger={item.supportsIsrael} ok={!item.supportsIsrael}>
                  {STRINGS[lang][item.supportsIsrael ? "yes" : "no"]}
                </Pill>
              </View>
            </Card>
          </Pressable>
        )}
      />

      {/* Scanner Sheet */}
      <Modal visible={showScanner} animationType="slide">
        <SafeAreaView style={{ flex: 1, backgroundColor: "#000" }}>
          <View style={{ padding: 12, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text style={{ color: "#fff", fontWeight: "700" }}>{t.scan}</Text>
            <TouchableOpacity onPress={() => setShowScanner(false)}>
              <Text style={{ color: "#fff" }}>{t.close}</Text>
            </TouchableOpacity>
          </View>
          {hasPermission === null && (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator />
              <Text style={{ color: "#fff", marginTop: 8 }}>{t.scanning}</Text>
            </View>
          )}
          {hasPermission === false && (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: "#fff", marginBottom: 12 }}>{t.needPermission}</Text>
              <TouchableOpacity
                onPress={async () => {
                  const { status } = await BarCodeScanner.requestPermissionsAsync();
                  setHasPermission(status === "granted");
                }}
                style={{ backgroundColor: "#10b981", paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12 }}
              >
                <Text style={{ color: "#fff", fontWeight: "700" }}>{t.grantPermission}</Text>
              </TouchableOpacity>
            </View>
          )}
          {hasPermission && (
            <BarCodeScanner
              onBarCodeScanned={onBarCodeScanned}
              style={{ flex: 1 }}
            />
          )}
        </SafeAreaView>
      </Modal>

      {/* Detail Sheet */}
      <Modal visible={!!detail} animationType="slide" transparent>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.3)", justifyContent: "flex-end" }}>
          <View style={{ backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, maxHeight: "80%" }}>
            {detail && (
              <>
                <View style={{ flexDirection: isRTL ? "row-reverse" : "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text style={[{ fontSize: 18, fontWeight: "800" }, dir]}>{detail.name}</Text>
                  <Pill danger={detail.supportsIsrael} ok={!detail.supportsIsrael}>
                    {STRINGS[lang][detail.supportsIsrael ? "yes" : "no"]}
                  </Pill>
                </View>
                <Text style={[{ color: "#6b7280", marginTop: 6 }, dir]}>
                  {t.brand}: {detail.brand}  •  {t.company}: {detail.company}
                </Text>
                <Text style={[{ color: "#6b7280", marginTop: 4 }, dir]}>
                  {t.category}: {detail.category}
                </Text>
                <View style={{ marginTop: 12 }}>
                  <Text style={[{ fontWeight: "800", marginBottom: 6 }, dir]}>{t.reason}</Text>
                  <Text style={dir}>{detail.reason || "—"}</Text>
                </View>
                <View style={{ marginTop: 12 }}>
                  <Text style={[{ fontWeight: "800", marginBottom: 6 }, dir]}>{t.alternatives}</Text>
                  <View style={{ flexDirection: isRTL ? "row-reverse" : "row", flexWrap: "wrap", gap: 8 }}>
                    {(detail.alternatives || []).map((alt, i) => (
                      <Pill key={i}>{alt}</Pill>
                    ))}
                  </View>
                </View>
                <TouchableOpacity onPress={() => setDetail(null)}
                  style={{ alignSelf: "center", marginTop: 16, backgroundColor: "#111827", paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12 }}>
                  <Text style={{ color: "#fff", fontWeight: "700" }}>{t.close}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Update Modal */}
      <Modal visible={updateOpen} animationType="fade" transparent>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center" }}>
          <View style={{ backgroundColor: "#fff", width: "92%", borderRadius: 16, padding: 16 }}>
            <Text style={[{ fontSize: 16, fontWeight: "800" }, dir]}>{t.pullRemote}</Text>
            <Text style={[{ color: "#6b7280", marginTop: 6 }, dir]}>{t.enterUrl}</Text>
            <TextInput
              placeholder={Platform.select({ ar: "https://…/products.json", default: "https://…/products.json" })}
              value={remoteUrl}
              onChangeText={setRemoteUrl}
              autoCapitalize="none"
              style={{
                backgroundColor: "#f9fafb",
                paddingHorizontal: 12,
                paddingVertical: 10,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: "#e5e7eb",
                marginTop: 10,
                textAlign: isRTL ? "right" : "left",
              }}
            />
            <View style={{ flexDirection: isRTL ? "row-reverse" : "row", gap: 10, marginTop: 14 }}>
              <TouchableOpacity onPress={pullRemote} style={{ backgroundColor: "#2563eb", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 }}>
                <Text style={{ color: "#fff", fontWeight: "700" }}>{t.save}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setUpdateOpen(false)} style={{ backgroundColor: "#9ca3af", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 }}>
                <Text style={{ color: "#fff", fontWeight: "700" }}>{t.cancel}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
