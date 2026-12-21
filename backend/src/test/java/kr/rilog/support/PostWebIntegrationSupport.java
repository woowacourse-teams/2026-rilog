package kr.rilog.support;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.event.RecordApplicationEvents;

@RecordApplicationEvents
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK, properties = {
        "post.view.registration.enabled=true",
        "post.analysis.enabled=false"
})
public abstract class PostWebIntegrationSupport extends ServiceSupport {
}
