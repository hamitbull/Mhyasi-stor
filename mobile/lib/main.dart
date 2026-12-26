import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

const apiBaseUrl = String.fromEnvironment('API_BASE_URL', defaultValue: '');

void main() => runApp(const MhyasiStoreApp());

class Product {
  const Product({required this.name, required this.price, required this.category, required this.emoji});
  final String name;
  final int price;
  final String category;
  final String emoji;

  factory Product.fromJson(Map<String, dynamic> json) => Product(
    name: json['name']?.toString() ?? 'Product',
    price: (json['price'] as num?)?.toInt() ?? 0,
    category: json['category']?.toString() ?? 'General',
    emoji: json['emoji']?.toString() ?? '🛍️',
  );
}

class MhyasiStoreApp extends StatelessWidget {
  const MhyasiStoreApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'MHYASI STORE',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff176b52)), useMaterial3: true),
    home: const StoreHome(),
  );
}

class StoreHome extends StatefulWidget {
  const StoreHome({super.key});
  @override
  State<StoreHome> createState() => _StoreHomeState();
}

class _StoreHomeState extends State<StoreHome> {
  final search = TextEditingController();
  int tab = 0;
  bool loading = false;
  List<Product> products = const [
    Product(name: 'Wireless Headphones', price: 18500, category: 'Electronics', emoji: '🎧'),
    Product(name: 'Classic Wrist Watch', price: 12500, category: 'Fashion', emoji: '⌚'),
    Product(name: 'Everyday Backpack', price: 9800, category: 'Accessories', emoji: '🎒'),
    Product(name: 'Smart Phone', price: 145000, category: 'Electronics', emoji: '📱'),
  ];

  @override
  void initState() { super.initState(); if (apiBaseUrl.isNotEmpty) loadProducts(); }

  Future<void> loadProducts() async {
    setState(() => loading = true);
    try {
      final response = await http.get(Uri.parse('$apiBaseUrl/api/products')).timeout(const Duration(seconds: 12));
      if (response.statusCode == 200) {
        final data = jsonDecode(response.body) as List<dynamic>;
        if (mounted) setState(() => products = data.map((e) => Product.fromJson(e as Map<String, dynamic>)).toList());
      }
    } catch (_) {
      // Keep the demo catalogue available when the API has not yet been deployed.
    } finally { if (mounted) setState(() => loading = false); }
  }

  @override
  Widget build(BuildContext context) {
    final filtered = products.where((p) => p.name.toLowerCase().contains(search.text.toLowerCase())).toList();
    return Scaffold(
      appBar: AppBar(title: const Text('MHYASI STORE', style: TextStyle(fontWeight: FontWeight.w900, letterSpacing: 1)), actions: [
        IconButton(onPressed: loadProducts, icon: const Icon(Icons.refresh)),
        IconButton(onPressed: () => ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Cart feature is coming next.'))), icon: const Icon(Icons.shopping_bag_outlined)),
      ]),
      body: tab == 0 ? RefreshIndicator(onRefresh: loadProducts, child: ListView(padding: const EdgeInsets.all(16), children: [
        Container(padding: const EdgeInsets.all(22), decoration: BoxDecoration(color: const Color(0xffe3f2ec), borderRadius: BorderRadius.circular(22)), child: const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('SHOP SMART. LIVE BETTER.', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Color(0xff176b52))),
          SizedBox(height: 8), Text('Discover products\nyou will love.', style: TextStyle(fontSize: 27, fontWeight: FontWeight.w900)),
          SizedBox(height: 6), Text('Welcome to your new shopping experience.'),
        ])),
        const SizedBox(height: 18),
        TextField(controller: search, onChanged: (_) => setState(() {}), decoration: InputDecoration(hintText: 'Search products', prefixIcon: const Icon(Icons.search), filled: true, border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide.none))),
        const SizedBox(height: 18),
        Row(children: [const Expanded(child: Text('Popular products', style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold))), if (loading) const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))]),
        const SizedBox(height: 12),
        GridView.builder(shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), itemCount: filtered.length, gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, childAspectRatio: .78, crossAxisSpacing: 12, mainAxisSpacing: 12), itemBuilder: (context, i) {
          final p = filtered[i];
          return Card(clipBehavior: Clip.antiAlias, child: InkWell(onTap: () => showDialog(context: context, builder: (_) => AlertDialog(title: Text(p.name), content: Text('Category: ${p.category}\nPrice: ₦${p.price}'), actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close'))])), child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Center(child: Text(p.emoji, style: const TextStyle(fontSize: 54)))),
            Text(p.category, style: TextStyle(color: Colors.grey.shade600, fontSize: 12)),
            const SizedBox(height: 4), Text(p.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.bold)),
            const SizedBox(height: 6), Text('₦${p.price}', style: const TextStyle(fontWeight: FontWeight.w900, color: Color(0xff176b52))),
          ]))));
        }),
      ])) : Center(child: Text(tab == 1 ? 'Your orders will appear here.' : 'Your account profile will appear here.')),
      bottomNavigationBar: NavigationBar(selectedIndex: tab, onDestinationSelected: (v) => setState(() => tab = v), destinations: const [
        NavigationDestination(icon: Icon(Icons.storefront_outlined), selectedIcon: Icon(Icons.storefront), label: 'Shop'),
        NavigationDestination(icon: Icon(Icons.receipt_long_outlined), label: 'Orders'),
        NavigationDestination(icon: Icon(Icons.person_outline), label: 'Account'),
      ]),
    );
  }
}
