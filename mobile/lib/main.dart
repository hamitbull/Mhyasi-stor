import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:webview_flutter/webview_flutter.dart';

void main() => runApp(const MhyasiApp());

class MhyasiApp extends StatelessWidget {
  const MhyasiApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'MHYASI STORE',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff6a0dAD)),
      useMaterial3: true,
    ),
    home: const StoreWebScreen(),
  );
}

class StoreWebScreen extends StatefulWidget {
  const StoreWebScreen({super.key});

  @override
  State<StoreWebScreen> createState() => _StoreWebScreenState();
}

class _StoreWebScreenState extends State<StoreWebScreen> {
  late final WebViewController controller;
  bool loading = true;
  bool failed = false;
  int progress = 0;

  @override
  void initState() {
    super.initState();
    controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xff6a0dad))
      ..setNavigationDelegate(NavigationDelegate(
        onProgress: (value) {
          if (mounted) setState(() => progress = value);
        },
        onPageStarted: (_) {
          if (mounted) setState(() { loading = true; failed = false; });
        },
        onPageFinished: (_) {
          if (mounted) setState(() => loading = false);
        },
        onWebResourceError: (error) {
          if (error.isForMainFrame == true && mounted) {
            setState(() { loading = false; failed = true; });
          }
        },
        onNavigationRequest: (request) {
          final uri = Uri.tryParse(request.url);
          if (uri == null) return NavigationDecision.prevent;
          if (uri.scheme == 'https' || uri.scheme == 'http' || uri.scheme == 'file') {
            return NavigationDecision.navigate;
          }
          return NavigationDecision.prevent;
        },
      ))
      ..loadFlutterAsset('assets/index.html');
  }

  Future<bool> _goBack() async {
    if (await controller.canGoBack()) {
      await controller.goBack();
      return false;
    }
    return true;
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: false,
    onPopInvokedWithResult: (didPop, result) async {
      if (!didPop) {
        final shouldExit = await _goBack();
        if (shouldExit) SystemNavigator.pop();
      }
    },
    child: Scaffold(
      body: SafeArea(
        child: Stack(
          children: [
            WebViewWidget(controller: controller),
            if (loading)
              Align(
                alignment: Alignment.topCenter,
                child: LinearProgressIndicator(value: progress == 100 ? null : progress / 100),
              ),
            if (failed)
              Center(
                child: Card(
                  margin: const EdgeInsets.all(24),
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.wifi_off, size: 42),
                        const SizedBox(height: 12),
                        const Text('An samu matsalar bude MHYASI STORE.'),
                        const SizedBox(height: 12),
                        FilledButton(
                          onPressed: () => controller.reload(),
                          child: const Text('Sake gwadawa'),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    ),
  );
}
