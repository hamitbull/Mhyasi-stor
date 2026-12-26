import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

const apiBaseUrl = String.fromEnvironment('API_BASE_URL', defaultValue: '');

void main() => runApp(const MhyasiStoreApp());

class Product {
  const Product({this.id, required this.name, required this.price, required this.category, required this.emoji, this.stock = 0, this.shopName = ''});
  final int? id;
  final String name;
  final int price;
  final String category;
  final String emoji;
  final int stock;
  final String shopName;

  factory Product.fromJson(Map<String, dynamic> json) => Product(
    id: (json['id'] as num?)?.toInt(),
    name: json['name']?.toString() ?? 'Product',
    price: (json['price'] as num?)?.toInt() ?? 0,
    category: json['category']?.toString() ?? 'General',
    emoji: json['emoji']?.toString() ?? '🛍️',
    stock: (json['stock_quantity'] as num?)?.toInt() ?? 0,
    shopName: json['shop_name']?.toString() ?? '',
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
  final cart = <String, int>{};
  int tab = 0;
  bool loading = false;
  bool submitting = false;
  String? lastOrder;
  List<Product> products = const [
    Product(name: 'Wireless Headphones', price: 18500, category: 'Electronics', emoji: '🎧'),
    Product(name: 'Classic Wrist Watch', price: 12500, category: 'Fashion', emoji: '⌚'),
    Product(name: 'Everyday Backpack', price: 9800, category: 'Accessories', emoji: '🎒'),
    Product(name: 'Smart Phone', price: 145000, category: 'Electronics', emoji: '📱'),
  ];

  @override
  void initState() { super.initState(); if (apiBaseUrl.isNotEmpty) loadProducts(); }

  @override
  void dispose() { search.dispose(); super.dispose(); }

  Future<void> loadProducts() async {
    if (apiBaseUrl.isEmpty) return;
    setState(() => loading = true);
    try {
      final response = await http.get(Uri.parse('$apiBaseUrl/api/products')).timeout(const Duration(seconds: 12));
      if (response.statusCode == 200) {
        final data = jsonDecode(response.body) as List<dynamic>;
        if (mounted) setState(() => products = data.map((e) => Product.fromJson(e as Map<String, dynamic>)).toList());
      }
    } catch (_) {
      if (mounted) _message('Could not reach the store server. Showing demo products.');
    } finally { if (mounted) setState(() => loading = false); }
  }

  void _message(String value) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(value)));
  }

  int get cartCount => cart.values.fold(0, (a, b) => a + b);
  int get cartTotal => products.where((p) => cart.containsKey(p.name)).fold(0, (sum, p) => sum + p.price * cart[p.name]!);

  void addToCart(Product product) {
    setState(() => cart[product.name] = (cart[product.name] ?? 0) + 1);
    _message('${product.name} added to cart');
  }

  void changeQuantity(Product product, int delta) {
    setState(() {
      final next = (cart[product.name] ?? 0) + delta;
      if (next <= 0) { cart.remove(product.name); } else { cart[product.name] = next; }
    });
  }

  Future<void> checkout() async {
    if (apiBaseUrl.isEmpty) {
      _message('Connect the deployed API before placing a real order. Demo products cannot be purchased.');
      return;
    }
    final selected = products.where((p) => cart.containsKey(p.name)).toList();
    if (selected.isEmpty || selected.any((p) => p.id == null)) {
      _message('Refresh the live catalogue before checkout.');
      return;
    }
    final name = TextEditingController();
    final phone = TextEditingController();
    final address = TextEditingController();
    final formKey = GlobalKey<FormState>();
    final details = await showDialog<Map<String, String>>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Delivery details'),
        content: Form(key: formKey, child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
          TextFormField(controller: name, decoration: const InputDecoration(labelText: 'Full name'), validator: (v) => (v == null || v.trim().length < 2) ? 'Enter your name' : null),
          TextFormField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Phone number'), validator: (v) => (v == null || v.trim().length < 7) ? 'Enter a valid phone' : null),
          TextFormField(controller: address, maxLines: 2, decoration: const InputDecoration(labelText: 'Delivery address'), validator: (v) => (v == null || v.trim().length < 8) ? 'Enter full address' : null),
        ]))),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialogContext), child: const Text('Cancel')),
          FilledButton(onPressed: () {
            if (formKey.currentState!.validate()) {
              Navigator.pop(dialogContext, {'name': name.text.trim(), 'phone': phone.text.trim(), 'address': address.text.trim()});
            }
          }, child: const Text('Continue')),
        ],
      ),
    );
    name.dispose(); phone.dispose(); address.dispose();
    if (details == null || !mounted) return;
    setState(() => submitting = true);
    try {
      final response = await http.post(
        Uri.parse('$apiBaseUrl/api/orders'),
        headers: {'content-type': 'application/json'},
        body: jsonEncode({
          'customer_name': details['name'],
          'phone': details['phone'],
          'delivery_address': details['address'],
          'items': selected.map((p) => {'product_id': p.id, 'quantity': cart[p.name]}).toList(),
        }),
      ).timeout(const Duration(seconds: 20));
      final result = jsonDecode(response.body) as Map<String, dynamic>;
      if (response.statusCode == 201 && result['ok'] == true) {
        setState(() { cart.clear(); lastOrder = result['order_number']?.toString(); tab = 2; });
        _message('Order created: ${lastOrder!}. Payment is not enabled yet.');
      } else {
        _message(result['error']?.toString() ?? 'Checkout failed. Please try again.');
      }
    } catch (_) {
      _message('Could not complete checkout. Check your internet connection and try again.');
    } finally { if (mounted) setState(() => submitting = false); }
  }

  Widget _shop() {
    final filtered = products.where((p) => p.name.toLowerCase().contains(search.text.toLowerCase())).toList();
    return RefreshIndicator(onRefresh: loadProducts, child: ListView(padding: const EdgeInsets.all(16), children: [
      Container(padding: const EdgeInsets.all(22), decoration: BoxDecoration(color: const Color(0xffe3f2ec), borderRadius: BorderRadius.circular(22)), child: const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('SHOP SMART. LIVE BETTER.', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Color(0xff176b52))),
        SizedBox(height: 8), Text('Discover products\nyou will love.', style: TextStyle(fontSize: 27, fontWeight: FontWeight.w900)),
        SizedBox(height: 6), Text('Shop from independent vendors and local stores.'),
      ])),
      const SizedBox(height: 18),
      TextField(controller: search, onChanged: (_) => setState(() {}), decoration: InputDecoration(hintText: 'Search products', prefixIcon: const Icon(Icons.search), filled: true, border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide.none))),
      const SizedBox(height: 18),
      Row(children: [const Expanded(child: Text('Popular products', style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold))), if (loading) const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))]),
      const SizedBox(height: 12),
      GridView.builder(shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), itemCount: filtered.length, gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, childAspectRatio: .70, crossAxisSpacing: 12, mainAxisSpacing: 12), itemBuilder: (context, i) {
        final p = filtered[i];
        return Card(clipBehavior: Clip.antiAlias, child: Padding(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Center(child: Text(p.emoji, style: const TextStyle(fontSize: 48)))),
          Text(p.category, style: TextStyle(color: Colors.grey.shade600, fontSize: 11)),
          const SizedBox(height: 3), Text(p.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.bold)),
          if (p.shopName.isNotEmpty) Text(p.shopName, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: Colors.grey.shade600, fontSize: 11)),
          const SizedBox(height: 5), Text('₦${p.price}', style: const TextStyle(fontWeight: FontWeight.w900, color: Color(0xff176b52))),
          const SizedBox(height: 7), SizedBox(width: double.infinity, child: FilledButton.tonalIcon(onPressed: () => addToCart(p), icon: const Icon(Icons.add_shopping_cart, size: 17), label: const Text('Add to cart'))),
        ])));
      }),
    ]));
  }

  Widget _cartPage() {
    final selected = products.where((p) => cart.containsKey(p.name)).toList();
    if (selected.isEmpty) return const Center(child: Column(mainAxisSize: MainAxisSize.min, children: [Icon(Icons.shopping_cart_outlined, size: 64), SizedBox(height: 12), Text('Your cart is empty', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)), Text('Add products from the Shop tab.')]));
    return ListView(padding: const EdgeInsets.all(16), children: [
      const Text('Your shopping cart', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
      const SizedBox(height: 12),
      ...selected.map((p) => Card(child: ListTile(
        leading: Text(p.emoji, style: const TextStyle(fontSize: 30)),
        title: Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis),
        subtitle: Text('₦${p.price} each'),
        trailing: Row(mainAxisSize: MainAxisSize.min, children: [
          IconButton(onPressed: () => changeQuantity(p, -1), icon: const Icon(Icons.remove_circle_outline)),
          Text('${cart[p.name]}', style: const TextStyle(fontWeight: FontWeight.bold)),
          IconButton(onPressed: () => changeQuantity(p, 1), icon: const Icon(Icons.add_circle_outline)),
        ]),
      ))),
      const SizedBox(height: 16),
      Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(children: [
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [const Text('Subtotal'), Text('₦$cartTotal', style: const TextStyle(fontWeight: FontWeight.bold))]),
        const Divider(),
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [const Text('Total', style: TextStyle(fontWeight: FontWeight.bold)), Text('₦$cartTotal', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: Color(0xff176b52)))]),
        const SizedBox(height: 12),
        SizedBox(width: double.infinity, child: FilledButton(onPressed: submitting ? null : checkout, child: submitting ? const CircularProgressIndicator() : const Text('Continue to checkout'))),
        const SizedBox(height: 6),
        const Text('Payment options will be added after secure payment verification is configured.', style: TextStyle(fontSize: 11, color: Colors.grey), textAlign: TextAlign.center),
      ]))),
    ]);
  }

  Widget _ordersPage() => Center(child: Padding(padding: const EdgeInsets.all(24), child: Column(mainAxisSize: MainAxisSize.min, children: [
    const Icon(Icons.receipt_long_outlined, size: 58),
    const SizedBox(height: 12), const Text('Your orders', style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
    if (lastOrder != null) ...[const SizedBox(height: 10), Text('Latest order: $lastOrder', style: const TextStyle(fontWeight: FontWeight.bold)), const Text('Status: Pending payment', textAlign: TextAlign.center)],
    const SizedBox(height: 8), const Text('Order history and tracking will be connected after customer sign-in is implemented.', textAlign: TextAlign.center),
  ])));

  @override
  Widget build(BuildContext context) {
    final pages = [_shop(), _cartPage(), _ordersPage(), const Center(child: Text('Your account profile will appear here.'))];
    return Scaffold(
      appBar: AppBar(title: const Text('MHYASI STORE', style: TextStyle(fontWeight: FontWeight.w900, letterSpacing: 1)), actions: [
        IconButton(onPressed: loadProducts, icon: const Icon(Icons.refresh)),
        Padding(padding: const EdgeInsets.only(right: 12), child: Center(child: Badge(label: Text('$cartCount'), child: const Icon(Icons.shopping_bag_outlined)))),
      ]),
      body: IndexedStack(index: tab, children: pages),
      bottomNavigationBar: NavigationBar(selectedIndex: tab, onDestinationSelected: (v) => setState(() => tab = v), destinations: const [
        NavigationDestination(icon: Icon(Icons.storefront_outlined), selectedIcon: Icon(Icons.storefront), label: 'Shop'),
        NavigationDestination(icon: Icon(Icons.shopping_cart_outlined), label: 'Cart'),
        NavigationDestination(icon: Icon(Icons.receipt_long_outlined), label: 'Orders'),
        NavigationDestination(icon: Icon(Icons.person_outline), label: 'Account'),
      ]),
    );
  }
}
