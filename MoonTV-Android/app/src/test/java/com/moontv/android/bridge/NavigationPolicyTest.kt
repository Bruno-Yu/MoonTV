package com.moontv.android.bridge

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NavigationPolicyTest {
    @Test
    fun accessLoginAndTheSiteStayInTheWebView() {
        assertTrue(NavigationPolicy.staysInWebView("https://moontv-52s.pages.dev/?tv=1"))
        assertTrue(NavigationPolicy.staysInWebView("https://team.cloudflareaccess.com/cdn-cgi/access/login/moontv-52s.pages.dev?kid=x&redirect_url=%2F"))
        assertTrue(NavigationPolicy.staysInWebView("https://moontv-52s.pages.dev/cdn-cgi/access/authorized?token=abc"))
        assertTrue(NavigationPolicy.staysInWebView("http://192.168.68.104:3000/"))
    }

    @Test
    fun otherSchemesAreBlocked() {
        assertFalse(NavigationPolicy.staysInWebView(null))
        assertFalse(NavigationPolicy.staysInWebView(""))
        assertFalse(NavigationPolicy.staysInWebView("intent://scan/#Intent;scheme=zxing;end"))
        assertFalse(NavigationPolicy.staysInWebView("market://details?id=x"))
        assertFalse(NavigationPolicy.staysInWebView("mailto:a@b.c"))
        assertFalse(NavigationPolicy.staysInWebView("javascript:alert(1)"))
        assertFalse(NavigationPolicy.staysInWebView("not a url"))
    }
}
